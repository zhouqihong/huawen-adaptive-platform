import { unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse';
import JSZip from 'jszip';
import { audit, db, id, nowIso } from './db.js';

const extensions = new Set(['.txt', '.md', '.docx', '.pdf', '.pptx']);
const maxArchiveExpandedBytes = 50 * 1024 * 1024;
const maxPdfPages = 200;
let activeParsers = 0;
const parserQueue: Array<() => void> = [];

async function withParserSlot<T>(operation: () => Promise<T>): Promise<T> {
  if (activeParsers >= 2) await new Promise<void>((resolve) => parserQueue.push(resolve));
  activeParsers += 1;
  try { return await operation(); }
  finally {
    activeParsers -= 1;
    parserQueue.shift()?.();
  }
}

function withTimeout<T>(promise: Promise<T>, label: string) {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error(`${label}解析超时，请拆分或简化文件后重试。`), { status: 422, code: 'PARSE_TIMEOUT' })), 20_000);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

function assertSignature(buffer: Buffer, extension: string) {
  if (['.docx', '.pptx'].includes(extension) && !buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw Object.assign(new Error('文件内容与 Office 文档格式不符。'), { status: 415, code: 'FILE_SIGNATURE_INVALID' });
  }
  if (extension === '.pdf' && buffer.subarray(0, 5).toString() !== '%PDF-') {
    throw Object.assign(new Error('文件内容与 PDF 格式不符。'), { status: 415, code: 'FILE_SIGNATURE_INVALID' });
  }
}

async function loadBoundedArchive(buffer: Buffer) {
  const archive = await JSZip.loadAsync(buffer);
  const entries = Object.values(archive.files).filter((entry) => !entry.dir);
  if (entries.length > 2000) throw Object.assign(new Error('压缩文档包含过多文件，请简化后重试。'), { status: 413 });
  const expandedBytes = entries.reduce((sum, entry) => sum + Number((entry as any)._data?.uncompressedSize || 0), 0);
  if (expandedBytes > maxArchiveExpandedBytes) throw Object.assign(new Error('文档解压后超过 50MB 安全上限。'), { status: 413 });
  return archive;
}

function decodeXml(value: string) {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

export async function extractResourceText(buffer: Buffer, originalName: string) {
  const extension = path.extname(originalName).toLowerCase();
  if (!extensions.has(extension)) throw Object.assign(new Error('仅支持 TXT、MD、DOCX、PDF、PPTX 文件。'), { status: 415 });
  if (!buffer.length) throw Object.assign(new Error('不能上传空文件。'), { status: 422 });
  assertSignature(buffer, extension);
  if (extension === '.txt' || extension === '.md') {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
    catch { throw Object.assign(new Error('文本文件必须使用 UTF-8 编码。'), { status: 415, code: 'TEXT_ENCODING_INVALID' }); }
  }
  return withParserSlot(async () => {
    if (extension === '.docx') {
      const archive = await loadBoundedArchive(buffer);
      if (!archive.file('word/document.xml')) throw Object.assign(new Error('DOCX 缺少正文内容。'), { status: 422 });
      return (await withTimeout(mammoth.extractRawText({ buffer }), 'DOCX')).value;
    }
    if (extension === '.pdf') {
      const parsed = await withTimeout(pdfParse(buffer, { max: maxPdfPages }), 'PDF');
      if (parsed.numpages > maxPdfPages) throw Object.assign(new Error(`PDF 不能超过 ${maxPdfPages} 页。`), { status: 413 });
      return parsed.text;
    }
    const archive = await loadBoundedArchive(buffer);
    const slideNames = Object.keys(archive.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!slideNames.length) throw Object.assign(new Error('PPTX 未包含可解析的幻灯片。'), { status: 422 });
    const slides = await withTimeout(Promise.all(slideNames.map(async (name) => {
      const xml = await archive.file(name)!.async('string');
      return [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXml(match[1])).join(' ');
    })), 'PPTX');
    return slides.join('\n\n');
  });
}

export function unitizeText(text: string) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
  if (!normalized) throw Object.assign(new Error('文件未解析出可用文本，请检查文件内容。'), { status: 422 });
  if (normalized.length > 2_000_000) throw Object.assign(new Error('解析后的文本超过 200 万字符，请拆分资源。'), { status: 413 });
  const paragraphs = normalized.split(/\n{2,}|\n/).map((part) => part.trim()).filter(Boolean).slice(0, 500);
  return paragraphs.map((content, index) => {
    const heading = content.split(/[：:。]/)[0].slice(0, 60) || `资源单元 ${index + 1}`;
    const keywords = [...new Set(content.match(/[\u4e00-\u9fff]{2}/g) || [])].slice(0, 30);
    return { id: id('unit'), ordinal: index + 1, heading, content, keywords };
  });
}

export function createResource(input: {
  schoolId: string; userId: string; originalName: string; mimeType: string; buffer: Buffer;
  title: string; resourceType: string; sourceName: string; sourceVersion: string; rightsStatus: string;
  rightsNote: string; reviewStatus: string; language: string; country: string; level: string; goals: string[];
  units: ReturnType<typeof unitizeText>;
}) {
  const extension = path.extname(input.originalName).toLowerCase();
  if (!extensions.has(extension)) throw Object.assign(new Error('文件类型不支持。'), { status: 415 });
  if (input.buffer.length > 10 * 1024 * 1024) throw Object.assign(new Error('单个文件不能超过 10MB。'), { status: 413 });
  const resourceId = id('res');
  const storedName = `${resourceId}${extension}`;
  const destination = path.resolve(process.cwd(), 'data', 'uploads', storedName);
  const uploadRoot = path.resolve(process.cwd(), 'data', 'uploads');
  if (!destination.startsWith(`${uploadRoot}${path.sep}`)) throw Object.assign(new Error('文件路径不合法。'), { status: 422 });
  const timestamp = nowIso();
  const transaction = db.transaction(() => {
    db.prepare(`INSERT INTO resources
      (id,school_id,title,resource_type,source_name,source_version,rights_status,rights_note,review_status,language,country,level,goals_json,stored_name,original_name,mime_type,size_bytes,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(resourceId, input.schoolId, input.title, input.resourceType,
      input.sourceName, input.sourceVersion, input.rightsStatus, input.rightsNote, input.reviewStatus, input.language,
      input.country, input.level, JSON.stringify(input.goals), storedName, input.originalName, input.mimeType,
      input.buffer.length, input.userId, timestamp, timestamp);
    const insertUnit = db.prepare('INSERT INTO resource_units (id,resource_id,ordinal,heading,content,keywords_json) VALUES (?,?,?,?,?,?)');
    input.units.forEach((unit) => insertUnit.run(unit.id, resourceId, unit.ordinal, unit.heading, unit.content, JSON.stringify(unit.keywords)));
    audit({ schoolId: input.schoolId, userId: input.userId, action: 'resource.upload', entityType: 'resource', entityId: resourceId,
      detail: { title: input.title, rightsStatus: input.rightsStatus, reviewStatus: input.reviewStatus } });
    return resourceId;
  });
  writeFileSync(destination, input.buffer, { flag: 'wx' });
  try { transaction(); } catch (error) {
    try { unlinkSync(destination); } catch { /* database error remains primary */ }
    throw error;
  }
  return resourceId;
}


