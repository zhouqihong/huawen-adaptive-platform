import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { audit, db, id, nowIso } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { hybridSearch } from '../retrieval.js';
import { mapResource, mapUnit } from '../serializers.js';
import { createResource, extractResourceText, unitizeText } from '../resourceService.js';

export const resourceRouter = Router();
resourceRouter.use(requireAuth);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const reviewers = ['resource_admin', 'school_admin', 'project_admin'] as const;

resourceRouter.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM resources WHERE school_id=? ORDER BY created_at DESC').all(req.auth!.schoolId);
  res.json({ items: rows.map(mapResource) });
});

resourceRouter.get('/search', (req, res) => {
  const query = z.string().trim().min(1).max(300).parse(req.query.q);
  const results = hybridSearch(req.auth!.schoolId, query, Number(req.query.limit || 10));
  res.json({ items: results, method: '关键词检索 + 128维特征哈希向量 + RRF融合重排', authorizedOnly: true });
});

resourceRouter.post('/', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(422).json({ error: '请选择需要上传的资源文件。', code: 'FILE_REQUIRED' });
    const fields = z.object({
      title: z.string().trim().min(2).max(200), resourceType: z.string().trim().min(1).max(50),
      sourceName: z.string().trim().min(1).max(200), sourceVersion: z.string().trim().min(1).max(100),
      rightsStatus: z.enum(['authorized', 'pending', 'restricted']).default('pending'), rightsNote: z.string().trim().min(2).max(2000),
      reviewStatus: z.enum(['draft', 'approved', 'rejected']).default('draft'), language: z.string().trim().min(1).max(50).default('中文'),
      country: z.string().trim().max(100).default('通用'), level: z.string().trim().max(100).default('未分级'), goals: z.string().max(1000).default(''),
    }).parse(req.body);
    const privileged = reviewers.includes(req.auth!.role as any);
    const text = await extractResourceText(req.file.buffer, req.file.originalname);
    const units = unitizeText(text);
    const resourceId = createResource({
      schoolId: req.auth!.schoolId, userId: req.auth!.id, originalName: req.file.originalname, mimeType: req.file.mimetype,
      buffer: req.file.buffer, title: fields.title, resourceType: fields.resourceType, sourceName: fields.sourceName,
      sourceVersion: fields.sourceVersion, rightsStatus: privileged ? fields.rightsStatus : 'pending', rightsNote: fields.rightsNote,
      reviewStatus: privileged ? fields.reviewStatus : 'draft', language: fields.language, country: fields.country,
      level: fields.level, goals: fields.goals.split(/[,，;；]/).map((item) => item.trim()).filter(Boolean), units,
    });
    res.status(201).json({ item: mapResource(db.prepare('SELECT * FROM resources WHERE id=?').get(resourceId)), unitCount: units.length });
  } catch (error) { next(error); }
});

resourceRouter.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM resources WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!row) return res.status(404).json({ error: '资源不存在或不在当前学校工作区。', code: 'NOT_FOUND' });
  const units = db.prepare('SELECT * FROM resource_units WHERE resource_id=? ORDER BY ordinal').all(req.params.id);
  const dependencies = db.prepare(`SELECT d.id,d.relation,d.target_resource_id AS targetId,r.title FROM resource_dependencies d
    JOIN resources r ON r.id=d.target_resource_id WHERE d.resource_id=? AND d.school_id=?`).all(req.params.id, req.auth!.schoolId);
  res.json({ item: mapResource(row), units: units.map(mapUnit), dependencies });
});

resourceRouter.post('/:id/review', requireRole(...reviewers), (req, res) => {
  const input = z.object({ rightsStatus: z.enum(['authorized', 'pending', 'restricted']), rightsNote: z.string().trim().min(2).max(2000),
    reviewStatus: z.enum(['draft', 'approved', 'rejected']) }).parse(req.body);
  const existing = db.prepare('SELECT id FROM resources WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!existing) return res.status(404).json({ error: '资源不存在或不在当前学校工作区。', code: 'NOT_FOUND' });
  db.transaction(() => {
    db.prepare('UPDATE resources SET rights_status=?,rights_note=?,review_status=?,updated_at=? WHERE id=?')
      .run(input.rightsStatus, input.rightsNote, input.reviewStatus, nowIso(), req.params.id);
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'resource.review', entityType: 'resource', entityId: req.params.id, detail: input });
  })();
  res.json({ item: mapResource(db.prepare('SELECT * FROM resources WHERE id=?').get(req.params.id)) });
});

resourceRouter.post('/:id/dependencies', requireRole(...reviewers), (req, res) => {
  const input = z.object({ targetId: z.string().min(1), relation: z.string().trim().min(2).max(100) }).parse(req.body);
  if (input.targetId === req.params.id) return res.status(422).json({ error: '资源不能关联自身。', code: 'SELF_DEPENDENCY' });
  const count = (db.prepare('SELECT COUNT(*) AS n FROM resources WHERE school_id=? AND id IN (?,?)').get(req.auth!.schoolId, req.params.id, input.targetId) as { n: number }).n;
  if (count !== 2) return res.status(404).json({ error: '关联资源必须属于同一学校工作区。', code: 'NOT_FOUND' });
  const dependencyId = id('dep');
  db.transaction(() => {
    db.prepare('INSERT INTO resource_dependencies (id,school_id,resource_id,target_resource_id,relation) VALUES (?,?,?,?,?)')
      .run(dependencyId, req.auth!.schoolId, req.params.id, input.targetId, input.relation);
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'resource.link', entityType: 'resource', entityId: req.params.id, detail: input });
  })();
  res.status(201).json({ id: dependencyId, ...input });
});
