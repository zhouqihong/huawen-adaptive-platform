import { z } from 'zod';
import { audit, db, id, nowIso, parseJson, saveVersion } from './db.js';
import { hybridSearch } from './retrieval.js';
import { emptyContent, mapAdaptation, mapTask } from './serializers.js';
import { modelConfigured, requestModelStep } from './model.js';
import { validateContent } from './quality.js';
import type { AdaptationContent, SceneConfig, SearchResult } from '../shared/types.js';

export const stepNames = ['备课课件智能体', '分层练习智能体', '语言文化适配智能体', '质量校验智能体'];

const slideSchema = z.object({ title: z.string().max(200), bullets: z.array(z.string().max(1000)).max(12), sourceUnitIds: z.array(z.string()).default([]) });
const designSchema = z.object({
  title: z.string().max(200), overview: z.string().max(5000), objectives: z.array(z.string().max(1000)).max(12),
  activities: z.array(z.object({ stage: z.string().max(100), minutes: z.number().int().positive().max(240), instruction: z.string().max(3000) })).max(20),
});
const exerciseSchema = z.object({
  id: z.string().max(30), level: z.enum(['基础', '进阶', '拓展']), question: z.string().max(3000), answer: z.string().max(3000),
  score: z.number().int().positive().max(100), sourceUnitIds: z.array(z.string()).default([]),
});

function selectedCitations(schoolId: string, resourceIds: string[], query: string) {
  const retrieved = hybridSearch(schoolId, query, 20).filter((item) => resourceIds.includes(item.resourceId));
  if (retrieved.length) return retrieved.slice(0, 12);
  const placeholders = resourceIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT u.id AS unit_id,u.resource_id,u.heading,u.content,r.title,r.source_name,r.source_version
    FROM resource_units u JOIN resources r ON r.id=u.resource_id
    WHERE r.school_id=? AND r.id IN (${placeholders}) AND r.rights_status='authorized' AND r.review_status='approved'
    ORDER BY u.ordinal LIMIT 12`).all(schoolId, ...resourceIds) as any[];
  return rows.map((row, index): SearchResult => ({ resourceId: row.resource_id, unitId: row.unit_id, title: row.title,
    heading: row.heading, snippet: row.content.slice(0, 240), sourceName: row.source_name, sourceVersion: row.source_version,
    keywordRank: index + 1, vectorRank: index + 1, rrfScore: 0 }));
}

function localStep(step: number, context: any, citations: SearchResult[]): Partial<AdaptationContent> {
  const sourceIds = citations.map((citation) => citation.unitId);
  if (step === 0) {
    const duration = context.lesson.duration_minutes as number;
    const stages = ['情境导入', '资源研读', '分层活动', '展示评价', '课堂总结'];
    const weights = [0.12, 0.22, 0.3, 0.24, 0.12];
    let used = 0;
    const activities = stages.map((stage, index) => {
      const minutes = index === stages.length - 1 ? duration - used : Math.max(1, Math.round(duration * weights[index]));
      used += minutes;
      return { stage, minutes, instruction: index === 2 ? '依据班级学情组织基础、进阶与拓展任务，教师观察并提供支架。' : `围绕“${context.lesson.title}”组织${stage}，结合授权资源与学生反应调整。` };
    });
    return {
      lessonDesign: {
        title: `${context.lesson.title}｜场景化课时设计`,
        overview: `面向${context.class.name}，依据${context.scene.countryLanguage}与${context.scene.learnerProfile}进行适配。草稿须由教师核查后使用。`,
        objectives: context.scene.teachingObjectives.split(/[；;\n]/).map((item: string) => item.trim()).filter(Boolean).slice(0, 8),
        activities,
      },
      slides: [
        { title: context.lesson.title, bullets: ['本课学习目标', '已有经验与主题情境'], sourceUnitIds: sourceIds.slice(0, 2) },
        { title: '资源研读与语言支持', bullets: citations.slice(0, 3).map((item) => `${item.heading}：${item.snippet.slice(0, 70)}`), sourceUnitIds: sourceIds.slice(0, 3) },
        { title: '分层课堂活动', bullets: ['基础：识别与匹配', '进阶：理解与运用', '拓展：表达与反思'], sourceUnitIds: sourceIds.slice(0, 3) },
        { title: '展示、评价与课后延伸', bullets: ['依据评价规则互评', '教师复核后布置延伸任务'], sourceUnitIds: sourceIds.slice(-2) },
      ],
    };
  }
  if (step === 1) {
    const first = citations[0];
    const second = citations[1] || first;
    return { exercises: [
      { id: 'Q1', level: '基础', question: `阅读“${first.heading}”，摘录其中两项关键信息。`, answer: first.snippet.slice(0, 160), score: 30, sourceUnitIds: [first.unitId] },
      { id: 'Q2', level: '进阶', question: `根据“${second.heading}”概括其教学要求，并说明适合本班的一项做法。`, answer: `资源依据：${second.snippet.slice(0, 120)}；班级做法由教师结合学情评定。`, score: 30, sourceUnitIds: [second.unitId] },
      { id: 'Q3', level: '拓展', question: '围绕本课主题写一段简短表达，并检查是否使用了本课目标词语。', answer: '开放性作答。评价依据：主题相关、目标词语使用恰当、表达清楚；不得以家庭信息完整度作为评分依据。', score: 40, sourceUnitIds: sourceIds.slice(0, 2) },
    ] };
  }
  if (step === 2) return { culturalNotes: [
    `国别语言适配：${context.scene.countryLanguage}。教师可提供必要媒介语支架，但不以翻译替代全部中文实践。`,
    `文化表达原则：${context.scene.rightsSafety}。文化比较基于可观察经验，避免本质化标签，允许学生不披露私人信息。`,
    `校本要求：${context.scene.schoolNorms}；教师要求：${context.scene.teacherRequirements}。`,
  ] };
  return {};
}

function assertResources(schoolId: string, resourceIds: string[]) {
  if (!resourceIds.length || resourceIds.length > 10 || new Set(resourceIds).size !== resourceIds.length) {
    throw Object.assign(new Error('请选择 1—10 个不重复的授权资源。'), { status: 422 });
  }
  const placeholders = resourceIds.map(() => '?').join(',');
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM resources WHERE school_id=? AND id IN (${placeholders})
    AND rights_status='authorized' AND review_status='approved'`).get(schoolId, ...resourceIds) as { n: number }).n;
  if (count !== resourceIds.length) throw Object.assign(new Error('仅可关联本校已授权且教学审核通过的资源。'), { status: 422 });
}

export function createAdaptation(input: { schoolId: string; userId: string; classId: string; lessonId: string; title: string; scene: SceneConfig; resourceIds: string[] }) {
  const lesson = db.prepare('SELECT id FROM lessons WHERE id=? AND school_id=? AND class_id=?').get(input.lessonId, input.schoolId, input.classId);
  if (!lesson) throw Object.assign(new Error('课时不存在或与班级不匹配。'), { status: 422 });
  assertResources(input.schoolId, input.resourceIds);
  const adaptationId = id('adp');
  const taskId = id('task');
  const timestamp = nowIso();
  const content = emptyContent();
  content.lessonDesign.title = input.title;
  db.transaction(() => {
    db.prepare(`INSERT INTO adaptations (id,school_id,class_id,lesson_id,title,status,scene_json,resource_ids_json,content_json,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,'queued',?,?,?,?,?,?)`).run(adaptationId, input.schoolId, input.classId, input.lessonId, input.title,
      JSON.stringify(input.scene), JSON.stringify(input.resourceIds), JSON.stringify(content), input.userId, timestamp, timestamp);
    db.prepare(`INSERT INTO tasks (id,school_id,adaptation_id,status,heartbeat_at,created_at,updated_at)
      VALUES (?,?,?,'queued',?,?,?)`).run(taskId, input.schoolId, adaptationId, timestamp, timestamp, timestamp);
    db.prepare('INSERT INTO task_logs (id,task_id,level,message,created_at) VALUES (?,?,?,?,?)')
      .run(id('log'), taskId, 'info', '任务已创建，等待执行备课课件智能体。', timestamp);
    saveVersion(adaptationId, input.userId, 'teacher_input', content, '创建适配任务并确认八维场景。');
    audit({ schoolId: input.schoolId, userId: input.userId, action: 'adaptation.create', entityType: 'adaptation', entityId: adaptationId, detail: { taskId } });
  })();
  return { adaptationId, taskId };
}

function taskRow(taskId: string) { return db.prepare('SELECT * FROM tasks WHERE id=?').get(taskId) as any; }
function adaptationRow(adaptationId: string) { return db.prepare('SELECT * FROM adaptations WHERE id=?').get(adaptationId) as any; }

function finalizeCancellation(taskId: string, adaptationId: string) {
  db.transaction(() => {
    db.prepare("UPDATE tasks SET status='cancelled',step_name='已取消',lease_owner='',lease_expires_at='',updated_at=? WHERE id=?")
      .run(nowIso(), taskId);
    db.prepare("UPDATE adaptations SET status='cancelled',updated_at=? WHERE id=?").run(nowIso(), adaptationId);
    db.prepare('INSERT INTO task_logs (id,task_id,level,message,created_at) VALUES (?,?,?,?,?)')
      .run(id('log'), taskId, 'info', '任务已取消，已保存的中间稿继续保留。', nowIso());
  })();
}

export async function runTaskStep(taskId: string, userId: string, expectedStep: number) {
  const task = taskRow(taskId);
  if (!task) throw Object.assign(new Error('任务不存在。'), { status: 404 });
  if (task.current_step !== expectedStep) {
    throw Object.assign(new Error('任务步骤已变化，请刷新进度后再执行，避免重复推进。'), { status: 409, code: 'TASK_STEP_CONFLICT' });
  }
  if (['completed', 'cancelled'].includes(task.status)) return mapTask(task);
  if (task.status === 'failed') throw Object.assign(new Error('失败任务请先点击重试。'), { status: 409 });
  if (task.cancel_requested) {
    finalizeCancellation(taskId, task.adaptation_id);
    return mapTask(taskRow(taskId));
  }
  if (task.current_step >= 4) throw Object.assign(new Error('任务步骤已全部完成。'), { status: 409 });
  const startedAt = Date.now();
  const timestamp = nowIso();
  const leaseOwner = id('lease');
  const leaseExpiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
  const acquired = db.prepare(`UPDATE tasks SET status='running',step_name=?,lease_owner=?,lease_expires_at=?,heartbeat_at=?,updated_at=?
    WHERE id=? AND current_step=? AND cancel_requested=0 AND status NOT IN ('completed','cancelled','failed')
      AND (lease_owner='' OR lease_expires_at='' OR lease_expires_at<=?)`)
    .run(stepNames[task.current_step], leaseOwner, leaseExpiresAt, timestamp, timestamp, taskId, task.current_step, timestamp);
  if (!acquired.changes) throw Object.assign(new Error('该任务步骤正在执行或状态已变化，请稍后查询进度。'), { status: 409, code: 'TASK_LEASE_CONFLICT' });
  try {
    const adaptation = adaptationRow(task.adaptation_id);
    const lesson = db.prepare('SELECT * FROM lessons WHERE id=?').get(adaptation.lesson_id) as any;
    const classInfo = db.prepare('SELECT * FROM classes WHERE id=?').get(adaptation.class_id) as any;
    const scene = parseJson<SceneConfig>(adaptation.scene_json, {} as SceneConfig);
    const resourceIds = parseJson<string[]>(adaptation.resource_ids_json, []);
    assertResources(task.school_id, resourceIds);
    const content = parseJson<AdaptationContent>(adaptation.content_json, emptyContent());
    const citations = selectedCitations(task.school_id, resourceIds, `${lesson.title} ${lesson.objectives} ${scene.teachingObjectives}`);
    if (!citations.length) throw new Error('未找到可用于适配的资源单元。');
    content.citations = citations;
    let modelUsage: { prompt_tokens?: number; completion_tokens?: number } = {};
    if (task.current_step < 3 && modelConfigured()) {
      const modelResult = await requestModelStep(stepNames[task.current_step], { scene, lesson, classInfo, resources: citations });
      if (modelResult) {
        const partial = modelResult.data as any;
        if (task.current_step === 0) {
          content.lessonDesign = designSchema.parse(partial.lessonDesign);
          content.slides = z.array(slideSchema).max(30).parse(partial.slides);
        } else if (task.current_step === 1) content.exercises = z.array(exerciseSchema).max(50).parse(partial.exercises);
        else content.culturalNotes = z.array(z.string().max(3000)).max(20).parse(partial.culturalNotes);
        content.provider = 'openai-compatible';
        modelUsage = modelResult.usage;
      }
    }
    if (task.current_step < 3 && content.provider === 'local-template') Object.assign(content, localStep(task.current_step, { scene, lesson, class: classInfo }, citations));
    if (task.current_step === 3) {
      content.quality = validateContent(content, true);
    }
    const nextStep = task.current_step + 1;
    const complete = nextStep === 4;
    db.transaction(() => {
      const latest = taskRow(taskId);
      if (latest.cancel_requested) throw Object.assign(new Error('任务已取消，本步骤结果未提交。'), { code: 'TASK_CANCELLED' });
      if (latest.lease_owner !== leaseOwner || latest.current_step !== task.current_step) {
        throw Object.assign(new Error('任务执行租约已变化，本步骤结果未提交。'), { status: 409, code: 'TASK_LEASE_LOST' });
      }
      db.prepare('UPDATE adaptations SET status=?,content_json=?,updated_at=? WHERE id=?')
        .run(complete ? 'review' : 'running', JSON.stringify(content), nowIso(), adaptation.id);
      db.prepare(`UPDATE tasks SET status=?,current_step=?,step_name=?,progress=?,heartbeat_at=?,lease_owner='',lease_expires_at='',updated_at=? WHERE id=?`)
        .run(complete ? 'completed' : 'running', nextStep, complete ? '等待教师终审' : stepNames[nextStep], nextStep * 25, nowIso(), nowIso(), taskId);
      db.prepare('INSERT INTO task_logs (id,task_id,level,message,created_at) VALUES (?,?,?,?,?)')
        .run(id('log'), taskId, 'info', `${stepNames[task.current_step]}执行完成，中间稿已保存。`, nowIso());
      db.prepare(`INSERT INTO model_usage (id,school_id,task_id,provider,model_name,prompt_tokens,completion_tokens,latency_ms,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id('usage'), task.school_id, taskId, content.provider,
        content.provider === 'local-template' ? '授权资源检索+校本模板+规则校验' : process.env.MODEL_NAME,
        modelUsage.prompt_tokens || 0, modelUsage.completion_tokens || 0, Date.now() - startedAt, 'completed', nowIso());
      saveVersion(adaptation.id, userId, 'system_draft', content, `${stepNames[task.current_step]}生成草稿。`);
    })();
  } catch (error) {
    const latest = taskRow(taskId);
    if ((error as { code?: string })?.code === 'TASK_CANCELLED' || latest.cancel_requested) {
      finalizeCancellation(taskId, task.adaptation_id);
    } else {
      const message = error instanceof Error ? error.message.slice(0, 500) : '任务执行失败。';
      db.transaction(() => {
        const failed = db.prepare("UPDATE tasks SET status='failed',error=?,heartbeat_at=?,lease_owner='',lease_expires_at='',updated_at=? WHERE id=? AND lease_owner=?")
          .run(message, nowIso(), nowIso(), taskId, leaseOwner);
        if (failed.changes) {
          db.prepare("UPDATE adaptations SET status='failed',updated_at=? WHERE id=?").run(nowIso(), task.adaptation_id);
          db.prepare('INSERT INTO task_logs (id,task_id,level,message,created_at) VALUES (?,?,?,?,?)').run(id('log'), taskId, 'error', message, nowIso());
        }
      })();
    }
  }
  return mapTask(taskRow(taskId));
}

export function getTask(taskId: string) {
  const task = taskRow(taskId);
  if (task?.status === 'running' && Date.now() - Date.parse(task.heartbeat_at) > 5 * 60 * 1000) {
    db.transaction(() => {
      db.prepare("UPDATE tasks SET status='failed',error='任务心跳超时，可从已完成步骤重试。',lease_owner='',lease_expires_at='',updated_at=? WHERE id=? AND status='running'")
        .run(nowIso(), taskId);
      db.prepare("UPDATE adaptations SET status='failed',updated_at=? WHERE id=?").run(nowIso(), task.adaptation_id);
    })();
  }
  return mapTask(taskRow(taskId));
}

export function cancelTask(taskId: string) {
  const task = taskRow(taskId);
  if (!task || ['completed', 'cancelled'].includes(task.status)) throw Object.assign(new Error('当前任务不能取消。'), { status: 409 });
  if (task.status === 'queued') {
    db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(taskId);
    finalizeCancellation(taskId, task.adaptation_id);
  } else {
    db.prepare('UPDATE tasks SET cancel_requested=1,updated_at=? WHERE id=?').run(nowIso(), taskId);
  }
  return mapTask(taskRow(taskId));
}

export function retryTask(taskId: string) {
  const task = taskRow(taskId);
  if (!task || task.status !== 'failed') throw Object.assign(new Error('仅失败任务可以重试。'), { status: 409 });
  db.prepare("UPDATE tasks SET status='queued',error='',cancel_requested=0,lease_owner='',lease_expires_at='',heartbeat_at=?,updated_at=? WHERE id=?").run(nowIso(), nowIso(), taskId);
  db.prepare("UPDATE adaptations SET status='queued',updated_at=? WHERE id=?").run(nowIso(), task.adaptation_id);
  return mapTask(taskRow(taskId));
}

export function updateContent(adaptationId: string, userId: string, input: Partial<AdaptationContent>) {
  const row = adaptationRow(adaptationId);
  if (!['review', 'rejected'].includes(row.status)) throw Object.assign(new Error('当前状态不可编辑送审稿。'), { status: 409 });
  const content = parseJson<AdaptationContent>(row.content_json, emptyContent());
  if (input.lessonDesign) content.lessonDesign = designSchema.parse(input.lessonDesign);
  if (input.slides) content.slides = z.array(slideSchema).max(30).parse(input.slides);
  if (input.exercises) content.exercises = z.array(exerciseSchema).max(50).parse(input.exercises);
  if (input.culturalNotes) content.culturalNotes = z.array(z.string().max(3000)).max(20).parse(input.culturalNotes);
  const resourceIds = parseJson<string[]>(row.resource_ids_json, []);
  const valid = (db.prepare(`SELECT COUNT(*) AS n FROM resources WHERE school_id=? AND id IN (${resourceIds.map(() => '?').join(',')})
    AND rights_status='authorized' AND review_status='approved'`).get(row.school_id, ...resourceIds) as { n: number }).n === resourceIds.length;
  content.quality = validateContent(content, valid);
  db.transaction(() => {
    db.prepare("UPDATE adaptations SET content_json=?,status='review',review_reason='',updated_at=? WHERE id=?").run(JSON.stringify(content), nowIso(), adaptationId);
    saveVersion(adaptationId, userId, 'teacher_revision', content, '教师修改并重新校验。');
    audit({ schoolId: row.school_id, userId, action: 'adaptation.edit', entityType: 'adaptation', entityId: adaptationId });
  })();
  return mapAdaptation(adaptationRow(adaptationId));
}

export function reviewAdaptation(adaptationId: string, userId: string, decision: 'approved' | 'rejected', reason: string) {
  const row = adaptationRow(adaptationId);
  if (row.status !== 'review') throw Object.assign(new Error('仅待审核资源包可以终审。'), { status: 409 });
  const content = parseJson<AdaptationContent>(row.content_json, emptyContent());
  if (decision === 'approved') {
    assertResources(row.school_id, parseJson<string[]>(row.resource_ids_json, []));
    content.quality = validateContent(content, true);
  }
  if (decision === 'approved' && content.quality.issues.some((issue) => issue.severity === 'blocker')) {
    throw Object.assign(new Error('存在权利、隐私或一致性阻断项，不能审核通过。'), { status: 422 });
  }
  if (decision === 'rejected' && !reason.trim()) throw Object.assign(new Error('退回时必须填写具体修改原因。'), { status: 422 });
  db.transaction(() => {
    db.prepare('UPDATE adaptations SET status=?,review_reason=?,content_json=?,updated_at=? WHERE id=?')
      .run(decision, decision === 'rejected' ? reason.trim() : '', JSON.stringify(content), nowIso(), adaptationId);
    saveVersion(adaptationId, userId, decision === 'approved' ? 'teacher_approved' : 'teacher_rejected', content, decision === 'approved' ? '教师终审通过。' : `教师退回：${reason.trim()}`);
    audit({ schoolId: row.school_id, userId, action: `adaptation.${decision}`, entityType: 'adaptation', entityId: adaptationId, detail: { reason: reason.trim() } });
  })();
  return mapAdaptation(adaptationRow(adaptationId));
}

export function getExportable(adaptationId: string) {
  const row = adaptationRow(adaptationId);
  if (!row || !['approved', 'exported'].includes(row.status)) throw Object.assign(new Error('仅教师终审通过的正式版本可以导出。'), { status: 409 });
  assertResources(row.school_id, parseJson<string[]>(row.resource_ids_json, []));
  const content = parseJson<AdaptationContent>(row.content_json, emptyContent());
  content.quality = validateContent(content, true);
  if (content.quality.issues.some((issue) => issue.severity === 'blocker')) {
    throw Object.assign(new Error('正式版本存在阻断项，不能导出。'), { status: 422 });
  }
  return mapAdaptation(row);
}

export function recordExport(adaptationId: string, userId: string, format: 'docx' | 'pptx' | 'pdf', bytes: number) {
  const candidate = getExportable(adaptationId);
  const row = adaptationRow(adaptationId);
  db.transaction(() => {
    assertResources(row.school_id, parseJson<string[]>(row.resource_ids_json, []));
    db.prepare("UPDATE adaptations SET status='exported',updated_at=? WHERE id=?").run(nowIso(), adaptationId);
    saveVersion(adaptationId, userId, 'exported', candidate.content, `导出教师终审版 ${format.toUpperCase()}。`);
    audit({ schoolId: row.school_id, userId, action: 'adaptation.export', entityType: 'adaptation', entityId: adaptationId, detail: { format, bytes } });
  })();
  return mapAdaptation(adaptationRow(adaptationId));
}
