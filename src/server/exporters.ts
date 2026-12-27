import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import PDFDocument from 'pdfkit';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import type { AdaptationContent } from '../shared/types.js';

const require = createRequire(import.meta.url);
const PptxGenJS = require('pptxgenjs') as typeof import('pptxgenjs').default;

function textParagraph(text: string) { return new Paragraph({ children: [new TextRun({ text, font: 'Microsoft YaHei', size: 21 })], spacing: { after: 100 } }); }

export async function exportDocx(content: AdaptationContent) {
  const children: Paragraph[] = [
    new Paragraph({ text: content.lessonDesign.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    new Paragraph({ text: '一、课时设计', heading: HeadingLevel.HEADING_1 }),
    textParagraph(content.lessonDesign.overview),
    new Paragraph({ text: '教学目标', heading: HeadingLevel.HEADING_2 }),
    ...content.lessonDesign.objectives.map((item) => textParagraph(`• ${item}`)),
    new Paragraph({ text: '课堂活动', heading: HeadingLevel.HEADING_2 }),
    ...content.lessonDesign.activities.map((item) => textParagraph(`${item.stage}（${item.minutes}分钟）：${item.instruction}`)),
    new Paragraph({ text: '二、分层练习', heading: HeadingLevel.HEADING_1 }),
    ...content.exercises.map((item) => textParagraph(`${item.id}【${item.level}｜${item.score}分】${item.question}`)),
    new Paragraph({ text: '三、参考答案与评价规则', heading: HeadingLevel.HEADING_1 }),
    ...content.exercises.map((item) => textParagraph(`${item.id}：${item.answer}`)),
    new Paragraph({ text: '四、语言文化适配说明', heading: HeadingLevel.HEADING_1 }),
    ...content.culturalNotes.map(textParagraph),
    new Paragraph({ text: '五、授权资源来源', heading: HeadingLevel.HEADING_1 }),
    ...content.citations.map((item) => textParagraph(`${item.title}（${item.sourceVersion}）｜${item.heading}｜${item.sourceName}｜单元 ${item.unitId}`)),
    textParagraph('本资源包经教师终审后生成；使用时仍应结合课堂实际进行调整。'),
  ];
  return Packer.toBuffer(new Document({ sections: [{ properties: {}, children }] }));
}

export async function exportPptx(content: AdaptationContent) {
  const presentation = new PptxGenJS();
  presentation.layout = 'LAYOUT_WIDE';
  presentation.author = '华文智配（教师终审版）';
  presentation.subject = '海外华校场景化课时资源包';
  presentation.title = content.lessonDesign.title;
  presentation.theme = {
    headFontFace: 'Microsoft YaHei', bodyFontFace: 'Microsoft YaHei',
  };
  content.slides.forEach((slideData) => {
    const slide = presentation.addSlide();
    slide.background = { color: 'F4F7F6' };
    slide.addShape(presentation.ShapeType.rect, { x: 0, y: 0, w: 0.16, h: 7.5, fill: { color: '155E63' }, line: { color: '155E63' } });
    slide.addText(slideData.title, { x: 0.65, y: 0.5, w: 11.8, h: 0.65, fontSize: 28, bold: true, color: '173B3F', margin: 0 });
    slide.addText(slideData.bullets.map((text) => ({ text, options: { bullet: { indent: 16 }, breakLine: true } })), {
      x: 0.8, y: 1.55, w: 11.4, h: 4.6, fontSize: 20, color: '243B3D', breakLine: false, valign: 'top', paraSpaceAfter: 18,
    });
    slide.addText('教师终审版｜来源单元已在配套 DOCX 中列明', { x: 0.8, y: 6.85, w: 8, h: 0.25, fontSize: 10, color: '647477', margin: 0 });
  });
  const sources = presentation.addSlide();
  sources.addText('授权资源与使用提示', { x: 0.65, y: 0.5, w: 11.8, h: 0.65, fontSize: 28, bold: true, color: '173B3F' });
  sources.addText(content.citations.map((item) => `${item.title}｜${item.heading}｜${item.sourceName}`).join('\n'), {
    x: 0.8, y: 1.5, w: 11.4, h: 4.8, fontSize: 16, color: '243B3D', valign: 'top', breakLine: false,
  });
  return await presentation.write({ outputType: 'nodebuffer' }) as Buffer;
}

function locateChineseFont() {
  const candidates = [process.env.PDF_FONT_PATH, 'C:/Windows/Fonts/simhei.ttf', 'C:/Windows/Fonts/msyh.ttc',
    '/System/Library/Fonts/PingFang.ttc', '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'].filter(Boolean) as string[];
  const font = candidates.find((candidate) => existsSync(candidate));
  if (!font) throw Object.assign(new Error('未找到中文字体，请配置 PDF_FONT_PATH 后导出 PDF。'), { status: 503 });
  return font;
}

export async function exportPdf(content: AdaptationContent) {
  const document = new PDFDocument({ size: 'A4', margins: { top: 52, bottom: 52, left: 52, right: 52 }, bufferPages: true });
  const chunks: Buffer[] = [];
  document.on('data', (chunk) => chunks.push(chunk));
  const completed = new Promise<Buffer>((resolve, reject) => {
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
  });
  document.font(locateChineseFont());
  document.fontSize(22).fillColor('#173B3F').text(content.lessonDesign.title, { align: 'center' });
  document.moveDown().fontSize(10).fillColor('#647477').text('华文智配｜教师终审打印版', { align: 'center' });
  const heading = (text: string) => document.moveDown().fontSize(16).fillColor('#155E63').text(text);
  const body = (text: string) => document.moveDown(0.35).fontSize(10.5).fillColor('#243B3D').text(text, { lineGap: 4 });
  heading('一、课时设计'); body(content.lessonDesign.overview);
  content.lessonDesign.objectives.forEach((item) => body(`• ${item}`));
  content.lessonDesign.activities.forEach((item) => body(`${item.stage}（${item.minutes}分钟）：${item.instruction}`));
  heading('二、分层练习'); content.exercises.forEach((item) => body(`${item.id}【${item.level}｜${item.score}分】${item.question}`));
  heading('三、参考答案与评价规则'); content.exercises.forEach((item) => body(`${item.id}：${item.answer}`));
  heading('四、语言文化适配说明'); content.culturalNotes.forEach(body);
  heading('五、授权资源来源'); content.citations.forEach((item) => body(`${item.title}｜${item.heading}｜${item.sourceName}｜${item.unitId}`));
  document.end();
  return completed;
}
