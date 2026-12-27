import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { audit, db, id, nowIso, parseJson } from '../db.js';
import { isSystemOperator, requireAuth, requireRole, requireSystemOperator } from '../auth.js';
import { mapClass, mapLesson } from '../serializers.js';
import { modelConfigured } from '../model.js';

export const miscRouter = Router();
miscRouter.use(requireAuth);
const teachers = ['teacher', 'school_admin', 'project_admin'] as const;

miscRouter.get('/dashboard', (req, res) => {
  const schoolId = req.auth!.schoolId;
  const scalar = (sql: string) => (db.prepare(sql).get(schoolId) as { n: number }).n;
  const recent = db.prepare(`SELECT a.id,a.title,a.status,a.updated_at AS updatedAt,l.title AS lessonTitle FROM adaptations a
    JOIN lessons l ON l.id=a.lesson_id WHERE a.school_id=? ORDER BY a.updated_at DESC LIMIT 6`).all(schoolId);
  res.json({ metrics: {
    resources: scalar('SELECT COUNT(*) AS n FROM resources WHERE school_id=?'),
    authorizedResources: scalar("SELECT COUNT(*) AS n FROM resources WHERE school_id=? AND rights_status='authorized' AND review_status='approved'"),
    adaptations: scalar('SELECT COUNT(*) AS n FROM adaptations WHERE school_id=?'),
    pendingReview: scalar("SELECT COUNT(*) AS n FROM adaptations WHERE school_id=? AND status='review'"),
    failedTasks: scalar("SELECT COUNT(*) AS n FROM tasks WHERE school_id=? AND status='failed'"),
  }, recent });
});

miscRouter.get('/classes', (req, res) => {
  const items = db.prepare('SELECT * FROM classes WHERE school_id=? ORDER BY created_at DESC').all(req.auth!.schoolId);
  res.json({ items: items.map(mapClass) });
});
miscRouter.post('/classes', requireRole(...teachers), (req, res) => {
  const input = z.object({ name: z.string().trim().min(2).max(100), country: z.string().trim().min(2).max(100),
    homeLanguages: z.array(z.string().trim().min(1).max(50)).max(10), learnerProfile: z.string().trim().min(2).max(2000) }).parse(req.body);
  const classId = id('class');
  db.transaction(() => {
    db.prepare('INSERT INTO classes (id,school_id,name,country,home_languages_json,learner_profile,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(classId, req.auth!.schoolId, input.name, input.country, JSON.stringify(input.homeLanguages), input.learnerProfile, nowIso());
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'class.create', entityType: 'class', entityId: classId });
  })();
  res.status(201).json({ item: mapClass(db.prepare('SELECT * FROM classes WHERE id=?').get(classId)) });
});

miscRouter.get('/lessons', (req, res) => {
  const classId = z.string().optional().parse(req.query.classId);
  const items = classId ? db.prepare('SELECT * FROM lessons WHERE school_id=? AND class_id=? ORDER BY created_at DESC').all(req.auth!.schoolId, classId)
    : db.prepare('SELECT * FROM lessons WHERE school_id=? ORDER BY created_at DESC').all(req.auth!.schoolId);
  res.json({ items: items.map(mapLesson) });
});
miscRouter.post('/lessons', requireRole(...teachers), (req, res) => {
  const input = z.object({ classId: z.string().min(1), title: z.string().trim().min(2).max(200), textbook: z.string().trim().min(1).max(200),
    unitName: z.string().trim().min(1).max(200), durationMinutes: z.number().int().min(10).max(240), objectives: z.string().trim().min(2).max(3000) }).parse(req.body);
  if (!db.prepare('SELECT id FROM classes WHERE id=? AND school_id=?').get(input.classId, req.auth!.schoolId)) return res.status(422).json({ error: '班级不存在或不属于当前工作区。' });
  const lessonId = id('lesson');
  db.transaction(() => {
    db.prepare('INSERT INTO lessons (id,school_id,class_id,title,textbook,unit_name,duration_minutes,objectives,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(lessonId, req.auth!.schoolId, input.classId, input.title, input.textbook, input.unitName, input.durationMinutes, input.objectives, nowIso());
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'lesson.create', entityType: 'lesson', entityId: lessonId });
  })();
  res.status(201).json({ item: mapLesson(db.prepare('SELECT * FROM lessons WHERE id=?').get(lessonId)) });
});

miscRouter.get('/surveys', (req, res) => {
  const rows = db.prepare('SELECT * FROM surveys WHERE school_id=? AND active=1').all(req.auth!.schoolId) as any[];
  res.json({ items: rows.map((row) => ({ id: row.id, title: row.title, surveyType: row.survey_type, questions: parseJson(row.questions_json, []) })) });
});
miscRouter.post('/surveys/:id/responses', (req, res) => {
  const survey = db.prepare('SELECT * FROM surveys WHERE id=? AND school_id=? AND active=1').get(req.params.id, req.auth!.schoolId) as any;
  if (!survey) return res.status(404).json({ error: '问卷不存在或已停用。' });
  const input = z.object({ answers: z.record(z.string(), z.number().int().min(1).max(5)), comment: z.string().max(3000).default('') }).parse(req.body);
  const questions = parseJson<Array<{ id: string }>>(survey.questions_json, []);
  if (questions.some((question) => !input.answers[question.id])) return res.status(422).json({ error: '请完成全部量表题后再提交。' });
  const responseId = id('response');
  db.transaction(() => {
    db.prepare('INSERT INTO survey_responses (id,survey_id,school_id,respondent_id,answers_json,comment,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(responseId, req.params.id, req.auth!.schoolId, req.auth!.id, JSON.stringify(input.answers), input.comment, nowIso());
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'survey.respond', entityType: 'survey', entityId: req.params.id });
  })();
  res.status(201).json({ id: responseId });
});

miscRouter.post('/feedback', requireRole(...teachers), (req, res) => {
  const input = z.object({ adaptationId: z.string().min(1), adopted: z.boolean(), prepMinutesBefore: z.number().min(0).max(10000),
    prepMinutesAfter: z.number().min(0).max(10000), editMinutes: z.number().min(0).max(10000), rating: z.number().int().min(1).max(5), comment: z.string().max(3000).default('') }).parse(req.body);
  const adaptation = db.prepare("SELECT id FROM adaptations WHERE id=? AND school_id=? AND status IN ('approved','exported')").get(input.adaptationId, req.auth!.schoolId);
  if (!adaptation) return res.status(422).json({ error: '仅可对已审核或已导出的资源包提交采用反馈。' });
  const feedbackId = id('feedback');
  db.transaction(() => {
    db.prepare(`INSERT INTO feedback (id,school_id,adaptation_id,teacher_id,adopted,prep_minutes_before,prep_minutes_after,edit_minutes,rating,comment,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(feedbackId, req.auth!.schoolId, input.adaptationId, req.auth!.id, input.adopted ? 1 : 0,
      input.prepMinutesBefore, input.prepMinutesAfter, input.editMinutes, input.rating, input.comment, nowIso());
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'feedback.create', entityType: 'adaptation', entityId: input.adaptationId });
  })();
  res.status(201).json({ id: feedbackId });
});

miscRouter.get('/analytics', (req, res) => {
  const schoolId = req.auth!.schoolId;
  const feedback = db.prepare(`SELECT COUNT(*) AS sampleCount,SUM(adopted) AS adoptedCount,AVG(prep_minutes_before) AS before,
    AVG(prep_minutes_after) AS after,AVG(edit_minutes) AS edit,AVG(rating) AS rating FROM feedback WHERE school_id=?`).get(schoolId) as any;
  const adaptations = db.prepare(`SELECT status,content_json FROM adaptations WHERE school_id=?`).all(schoolId) as any[];
  const completed = adaptations.filter((item) => !['queued', 'running', 'draft'].includes(item.status));
  const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const qualityRows = completed.map((item) => parseJson<any>(item.content_json, {}).quality).filter((quality) => quality && quality.contentAccuracy !== undefined);
  const surveyRows = db.prepare(`SELECT sr.answers_json,s.questions_json FROM survey_responses sr JOIN surveys s ON s.id=sr.survey_id WHERE sr.school_id=?`).all(schoolId) as any[];
  const questionTotals = new Map<string, { text: string; total: number; count: number }>();
  surveyRows.forEach((row) => {
    const answers = parseJson<Record<string, number>>(row.answers_json, {});
    parseJson<Array<{ id: string; text: string }>>(row.questions_json, []).forEach((question) => {
      const current = questionTotals.get(question.id) || { text: question.text, total: 0, count: 0 };
      current.total += answers[question.id] || 0; current.count += 1; questionTotals.set(question.id, current);
    });
  });
  const traiItems = [...questionTotals.entries()].map(([questionId, value]) => ({ id: questionId, text: value.text, average: value.total / value.count }));
  res.json({ feedback: { sampleCount: feedback.sampleCount, adoptedCount: feedback.adoptedCount || 0,
    adoptionRate: feedback.sampleCount ? feedback.adoptedCount / feedback.sampleCount : null,
    prepMinutesBefore: feedback.before, prepMinutesAfter: feedback.after, editMinutes: feedback.edit, rating: feedback.rating },
    quality: { sampleCount: qualityRows.length, failedCount: adaptations.filter((item) => item.status === 'failed').length,
      rejectedCount: adaptations.filter((item) => item.status === 'rejected').length,
      contentAccuracy: average(qualityRows.map((item) => item.contentAccuracy)), answerAccuracy: average(qualityRows.map((item) => item.answerAccuracy)),
      crossCarrierConsistency: average(qualityRows.map((item) => item.crossCarrierConsistency)) },
    trai: { sampleCount: surveyRows.length, items: traiItems, overall: average(traiItems.map((item) => item.average)) } });
});

miscRouter.get('/admin', requireRole('school_admin', 'project_admin'), (req, res) => {
  const schoolId = req.auth!.schoolId;
  const users = db.prepare(`SELECT u.id,u.email,u.name,m.role,m.school_id AS schoolId FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.school_id=?`).all(schoolId);
  const audits = db.prepare(`SELECT a.action,a.entity_type AS entityType,a.entity_id AS entityId,a.detail_json AS detail,a.created_at AS createdAt,u.name AS userName
    FROM audit_logs a JOIN users u ON u.id=a.user_id WHERE a.school_id=? ORDER BY a.created_at DESC LIMIT 100`).all(schoolId) as any[];
  const usage = db.prepare(`SELECT provider,model_name AS modelName,prompt_tokens AS promptTokens,completion_tokens AS completionTokens,latency_ms AS latencyMs,status,created_at AS createdAt
    FROM model_usage WHERE school_id=? ORDER BY created_at DESC LIMIT 50`).all(schoolId);
  res.json({ users, audits: audits.map((item) => ({ ...item, detail: parseJson(item.detail, {}) })), usage,
    model: { configured: modelConfigured(), name: modelConfigured() ? process.env.MODEL_NAME : '本地模板与规则引擎' },
    capabilities: { schoolExport: true, systemBackup: isSystemOperator(req.auth!.email) } });
});

miscRouter.post('/admin/users', requireRole('school_admin', 'project_admin'), async (req, res, next) => {
  try {
    const input = z.object({ email: z.string().trim().toLowerCase().email().max(200), name: z.string().trim().min(2).max(100),
      password: z.string().min(10).max(128), role: z.enum(['school_admin', 'teacher', 'resource_admin']) }).parse(req.body);
    const userId = id('user');
    const hash = await bcrypt.hash(input.password, 12);
    db.transaction(() => {
      db.prepare('INSERT INTO users (id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)').run(userId, input.email, input.name, hash, nowIso());
      db.prepare('INSERT INTO memberships (id,user_id,school_id,role) VALUES (?,?,?,?)').run(id('member'), userId, req.auth!.schoolId, input.role);
      audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'membership.create', entityType: 'user', entityId: userId, detail: { role: input.role } });
    })();
    res.status(201).json({ id: userId, email: input.email, name: input.name, role: input.role });
  } catch (error) { next(error); }
});

miscRouter.post('/admin/school-export', requireRole('school_admin', 'project_admin'), (req, res) => {
  const schoolId = req.auth!.schoolId;
  const data = {
    school: db.prepare('SELECT id,name,country,created_at FROM schools WHERE id=?').get(schoolId),
    members: db.prepare(`SELECT u.id,u.email,u.name,m.role,m.school_id FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.school_id=?`).all(schoolId),
    resources: db.prepare('SELECT * FROM resources WHERE school_id=?').all(schoolId),
    resourceUnits: db.prepare(`SELECT u.* FROM resource_units u JOIN resources r ON r.id=u.resource_id WHERE r.school_id=?`).all(schoolId),
    resourceDependencies: db.prepare('SELECT * FROM resource_dependencies WHERE school_id=?').all(schoolId),
    classes: db.prepare('SELECT * FROM classes WHERE school_id=?').all(schoolId),
    lessons: db.prepare('SELECT * FROM lessons WHERE school_id=?').all(schoolId),
    adaptations: db.prepare('SELECT * FROM adaptations WHERE school_id=?').all(schoolId),
    adaptationVersions: db.prepare(`SELECT v.* FROM adaptation_versions v JOIN adaptations a ON a.id=v.adaptation_id WHERE a.school_id=?`).all(schoolId),
    tasks: db.prepare('SELECT * FROM tasks WHERE school_id=?').all(schoolId),
    taskLogs: db.prepare(`SELECT l.* FROM task_logs l JOIN tasks t ON t.id=l.task_id WHERE t.school_id=?`).all(schoolId),
    feedback: db.prepare('SELECT * FROM feedback WHERE school_id=?').all(schoolId),
    surveys: db.prepare('SELECT * FROM surveys WHERE school_id=?').all(schoolId),
    surveyResponses: db.prepare('SELECT * FROM survey_responses WHERE school_id=?').all(schoolId),
    modelUsage: db.prepare('SELECT * FROM model_usage WHERE school_id=?').all(schoolId),
    auditLogs: db.prepare('SELECT * FROM audit_logs WHERE school_id=?').all(schoolId),
  };
  audit({ schoolId, userId: req.auth!.id, action: 'school.export', entityType: 'school', entityId: schoolId });
  res.setHeader('content-disposition', `attachment; filename="school-${schoolId}-export.json"`);
  res.json({ formatVersion: 1, exportedAt: nowIso(), schoolId, data });
});

miscRouter.post('/admin/backup', requireSystemOperator, async (req, res, next) => {
  try {
    const backupDirectory = path.resolve(process.cwd(), 'data', 'backups');
    mkdirSync(backupDirectory, { recursive: true });
    const destination = path.join(backupDirectory, `huawen-${Date.now()}.db`);
    await db.backup(destination);
    audit({ schoolId: req.auth!.schoolId, userId: req.auth!.id, action: 'system.backup', entityType: 'database', entityId: path.basename(destination) });
    res.download(destination, 'huawen-backup.db');
  } catch (error) { next(error); }
});
