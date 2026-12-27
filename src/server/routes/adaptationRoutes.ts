import { Router } from 'express';
import { z } from 'zod';
import { audit, db } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { mapAdaptation, mapTask } from '../serializers.js';
import { cancelTask, createAdaptation, getExportable, getTask, recordExport, retryTask, reviewAdaptation, runTaskStep, updateContent } from '../adaptationService.js';
import { exportDocx, exportPdf, exportPptx } from '../exporters.js';

export const adaptationRouter = Router();
adaptationRouter.use(requireAuth);
const teachers = ['teacher', 'school_admin', 'project_admin'] as const;
const sceneSchema = z.object({
  countryLanguage: z.string().trim().min(2).max(2000), schoolNorms: z.string().trim().min(2).max(2000),
  learnerProfile: z.string().trim().min(2).max(2000), textbookLesson: z.string().trim().min(2).max(2000),
  teachingObjectives: z.string().trim().min(2).max(2000), knowledgeRules: z.string().trim().min(2).max(2000),
  teacherRequirements: z.string().trim().min(2).max(2000), rightsSafety: z.string().trim().min(2).max(2000),
});

adaptationRouter.get('/', (req, res) => {
  const rows = db.prepare(`SELECT a.*,c.name AS class_name,l.title AS lesson_title FROM adaptations a
    JOIN classes c ON c.id=a.class_id JOIN lessons l ON l.id=a.lesson_id WHERE a.school_id=? ORDER BY a.created_at DESC`).all(req.auth!.schoolId) as any[];
  res.json({ items: rows.map((row) => ({ ...mapAdaptation(row), className: row.class_name, lessonTitle: row.lesson_title })) });
});

adaptationRouter.post('/', requireRole(...teachers), (req, res) => {
  const input = z.object({ classId: z.string().min(1), lessonId: z.string().min(1), title: z.string().trim().min(2).max(200),
    scene: sceneSchema, resourceIds: z.array(z.string()).min(1).max(10) }).parse(req.body);
  const result = createAdaptation({ schoolId: req.auth!.schoolId, userId: req.auth!.id, ...input });
  res.status(201).json(result);
});

adaptationRouter.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM adaptations WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!row) return res.status(404).json({ error: '适配资源包不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const task = db.prepare('SELECT * FROM tasks WHERE adaptation_id=? ORDER BY created_at DESC LIMIT 1').get(req.params.id) as any;
  res.json({ item: mapAdaptation(row), task: task ? mapTask(task) : null });
});

adaptationRouter.put('/:id/content', requireRole(...teachers), (req, res) => {
  const owned = db.prepare('SELECT id FROM adaptations WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!owned) return res.status(404).json({ error: '资源包不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const input = z.object({ lessonDesign: z.any().optional(), slides: z.any().optional(), exercises: z.any().optional(), culturalNotes: z.any().optional() }).parse(req.body);
  const item = updateContent(req.params.id, req.auth!.id, input);
  res.json({ item });
});

adaptationRouter.post('/:id/review', requireRole(...teachers), (req, res) => {
  const owned = db.prepare('SELECT id FROM adaptations WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!owned) return res.status(404).json({ error: '资源包不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const input = z.object({ decision: z.enum(['approved', 'rejected']), reason: z.string().max(2000).default('') }).parse(req.body);
  const item = reviewAdaptation(req.params.id, req.auth!.id, input.decision, input.reason);
  res.json({ item });
});

adaptationRouter.get('/:id/versions', (req, res) => {
  const owned = db.prepare('SELECT id FROM adaptations WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!owned) return res.status(404).json({ error: '资源包不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const items = db.prepare(`SELECT v.id,v.version_no AS versionNo,v.version_type AS versionType,v.note,v.created_at AS createdAt,u.name AS createdBy
    FROM adaptation_versions v JOIN users u ON u.id=v.created_by WHERE v.adaptation_id=? ORDER BY v.version_no DESC`).all(req.params.id);
  res.json({ items });
});

adaptationRouter.get('/:id/export/:format', requireRole(...teachers), async (req, res, next) => {
  try {
    const owned = db.prepare('SELECT id FROM adaptations WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
    if (!owned) return res.status(404).json({ error: '资源包不存在或不在当前工作区。', code: 'NOT_FOUND' });
    const candidate = getExportable(req.params.id);
    const format = z.enum(['docx', 'pptx', 'pdf']).parse(req.params.format);
    const buffer = format === 'docx' ? await exportDocx(candidate.content) : format === 'pptx' ? await exportPptx(candidate.content) : await exportPdf(candidate.content);
    const item = recordExport(req.params.id, req.auth!.id, format, buffer.length);
    const extension = format;
    const mime = format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : format === 'pptx' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'application/pdf';
    res.setHeader('content-type', mime);
    res.setHeader('content-disposition', `attachment; filename="lesson-${item.id}.${extension}"; filename*=UTF-8''${encodeURIComponent(item.title)}.${extension}`);
    res.send(buffer);
  } catch (error) { next(error); }
});

export const taskRouter = Router();
taskRouter.use(requireAuth);

taskRouter.get('/', (req, res) => {
  const rows = db.prepare('SELECT id FROM tasks WHERE school_id=? ORDER BY created_at DESC LIMIT 100').all(req.auth!.schoolId) as { id: string }[];
  const items = rows.map((row) => {
    const task = getTask(row.id);
    const adaptation = db.prepare('SELECT title FROM adaptations WHERE id=?').get(task.adaptationId) as { title: string };
    return { ...task, adaptationTitle: adaptation.title };
  });
  res.json({ items });
});

taskRouter.get('/:id', (req, res) => {
  const row = db.prepare('SELECT id FROM tasks WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!row) return res.status(404).json({ error: '任务不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const logs = db.prepare('SELECT level,message,created_at AS createdAt FROM task_logs WHERE task_id=? ORDER BY created_at').all(req.params.id);
  res.json({ item: getTask(req.params.id), logs });
});

taskRouter.post('/:id/step', requireRole(...teachers), async (req, res, next) => {
  try {
    const row = db.prepare('SELECT id,adaptation_id FROM tasks WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId) as any;
    if (!row) return res.status(404).json({ error: '任务不存在或不在当前工作区。', code: 'NOT_FOUND' });
    const input = z.object({ expectedStep: z.number().int().min(0).max(3) }).parse(req.body);
    const item = await runTaskStep(req.params.id, req.auth!.id, input.expectedStep);
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'task.step', entityType: 'task', entityId: req.params.id,
      detail: { adaptationId: row.adaptation_id, status: item.status, currentStep: item.currentStep } });
    res.json({ item });
  } catch (error) { next(error); }
});

taskRouter.post('/:id/cancel', requireRole(...teachers), (req, res) => {
  const row = db.prepare('SELECT id FROM tasks WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!row) return res.status(404).json({ error: '任务不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const item = cancelTask(req.params.id);
  audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'task.cancel', entityType: 'task', entityId: req.params.id });
  res.json({ item });
});

taskRouter.post('/:id/retry', requireRole(...teachers), (req, res) => {
  const row = db.prepare('SELECT id FROM tasks WHERE id=? AND school_id=?').get(req.params.id, req.auth!.schoolId);
  if (!row) return res.status(404).json({ error: '任务不存在或不在当前工作区。', code: 'NOT_FOUND' });
  const item = retryTask(req.params.id);
  audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'task.retry', entityType: 'task', entityId: req.params.id });
  res.json({ item });
});
