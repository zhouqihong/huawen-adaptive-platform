import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { unlinkSync } from 'node:fs';

process.env.DB_PATH = './data/test-huawen.db';
process.env.SEED_DEMO = 'true';
process.env.MODEL_BASE_URL = '';
const { app } = await import('../src/server/app');
const { db } = await import('../src/server/db');
const { tokenize, hybridSearch } = await import('../src/server/retrieval');

const teacher = request.agent(app);
const resourceAdmin = request.agent(app);
const schoolAdmin = request.agent(app);
const projectAdmin = request.agent(app);
const outsider = request.agent(app);
const csrf: Record<string, string> = {};

async function login(agent: any, key: string, email: string) {
  const response = await agent.post('/api/auth/login').send({ email, password: 'Huawen2026!' });
  expect(response.status).toBe(200);
  csrf[key] = response.body.csrfToken;
}
const secure = (agent: any, key: string, method: string, path: string) => agent[method](path).set('x-csrf-token', csrf[key]);

beforeAll(async () => {
  await Promise.all([
    login(teacher, 'teacher', 'teacher@huawen.local'), login(resourceAdmin, 'resource', 'resource@huawen.local'),
    login(schoolAdmin, 'admin', 'admin@huawen.local'), login(projectAdmin, 'project', 'project@huawen.local'),
    login(outsider, 'outsider', 'other@huawen.local'),
  ]);
});

afterAll(() => {
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    try { unlinkSync(`data/test-huawen.db${suffix}`); } catch { /* already absent */ }
  }
});

describe('认证、权限与资源准入', () => {
  it('拒绝无效登录和未登录访问', async () => {
    const invalid = await request(app).post('/api/auth/login').send({ email: 'teacher@huawen.local', password: 'wrong' });
    expect(invalid.status).toBe(401);
    expect((await request(app).get('/api/resources')).status).toBe(401);
  });

  it('拒绝缺失 CSRF 的写操作与跨学校读取', async () => {
    expect((await teacher.post('/api/classes').send({})).status).toBe(403);
    expect((await outsider.get('/api/resources/resource-lesson')).status).toBe(404);
    expect((await teacher.get('/api/admin')).status).toBe(403);
  });

  it('混合检索包含中文二元词并排除未授权资源', () => {
    expect(tokenize('分层教学 AI')).toEqual(expect.arrayContaining(['分层', '层教', '教学', 'ai']));
    const results = hybridSearch('school-demo', '分层练习', 10);
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((item) => item.resourceId !== 'resource-pending')).toBe(true);
    expect(results[0]).toHaveProperty('sourceName');
  });

  it('教师上传保持待审核，资源管理员批准后方可检索', async () => {
    const uploaded = await secure(teacher, 'teacher', 'post', '/api/resources')
      .field('title', '教师上传权利测试').field('resourceType', 'document').field('sourceName', '测试自编')
      .field('sourceVersion', '1').field('rightsStatus', 'authorized').field('reviewStatus', 'approved')
      .field('rightsNote', '用于验证教师不能直接批准资源').attach('file', Buffer.from('权利测试\n这是教师上传的分层练习授权验证内容。'), 'rights.txt');
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.item.rightsStatus).toBe('pending');
    expect(uploaded.body.item.reviewStatus).toBe('draft');
    const resourceId = uploaded.body.item.id;
    let search = await teacher.get('/api/resources/search').query({ q: '权利测试' });
    expect(search.body.items.some((item: any) => item.resourceId === resourceId)).toBe(false);
    const reviewed = await secure(resourceAdmin, 'resource', 'post', `/api/resources/${resourceId}/review`)
      .send({ rightsStatus: 'authorized', rightsNote: '测试自编内容，权利明确', reviewStatus: 'approved' });
    expect(reviewed.status).toBe(200);
    search = await teacher.get('/api/resources/search').query({ q: '权利测试' });
    expect(search.body.items.some((item: any) => item.resourceId === resourceId)).toBe(true);
  });
});

describe('适配长任务、审核、导出与评价闭环', () => {
  let adaptationId = '';
  let taskId = '';
  let content: any;

  it('Init 创建任务并拒绝不匹配课时', async () => {
    const scene = {
      countryLanguage: '意大利语家庭背景，中文课堂', schoolNorms: '45分钟课时，使用校本课时模板',
      learnerProfile: '七年级混合水平，需要三层任务', textbookLesson: '校本演示教材第一单元节日与家庭',
      teachingObjectives: '理解主题语段；运用核心词汇完成表达', knowledgeRules: '练习须有答案和来源，总分100分',
      teacherRequirements: '包含课堂活动和三层练习', rightsSafety: '仅使用授权资源，不采集学生敏感信息',
    };
    const response = await secure(teacher, 'teacher', 'post', '/api/adaptations').send({
      classId: 'class-demo', lessonId: 'lesson-demo', title: '节日与家庭场景化资源包', scene,
      resourceIds: ['resource-lesson', 'resource-culture', 'resource-assessment'],
    });
    expect(response.status).toBe(201);
    adaptationId = response.body.adaptationId;
    taskId = response.body.taskId;
    expect((await teacher.get(`/api/tasks/${taskId}`)).body.item.status).toBe('queued');
    expect((await outsider.get(`/api/adaptations/${adaptationId}`)).status).toBe(404);
    expect((await secure(teacher, 'teacher', 'post', '/api/adaptations').send({ classId: 'class-demo', lessonId: 'missing', title: '错误课时', scene, resourceIds: ['resource-lesson'] })).status).toBe(422);
  });

  it('Step 逐步执行四个智能体并保留中间版本', async () => {
    for (let step = 1; step <= 4; step += 1) {
      const response = await secure(teacher, 'teacher', 'post', `/api/tasks/${taskId}/step`).send({ expectedStep: step - 1 });
      expect(response.status).toBe(200);
      expect(response.body.item.currentStep).toBe(step);
      expect(response.body.item.progress).toBe(step * 25);
    }
    const detail = await teacher.get(`/api/adaptations/${adaptationId}`);
    expect(detail.body.item.status).toBe('review');
    content = detail.body.item.content;
    expect(content.exercises).toHaveLength(3);
    expect(content.citations.length).toBeGreaterThan(0);
    expect(content.quality.issues.filter((item: any) => item.severity === 'blocker')).toHaveLength(0);
    expect((await teacher.get(`/api/adaptations/${adaptationId}/versions`)).body.items.length).toBeGreaterThanOrEqual(5);
    const repeated = await secure(teacher, 'teacher', 'post', `/api/tasks/${taskId}/step`).send({ expectedStep: 3 });
    expect(repeated.status).toBe(409);
    expect(repeated.body.code).toBe('TASK_STEP_CONFLICT');
  });

  it('隐私阻断项不能审核，教师修正后才能通过', async () => {
    const risky = structuredClone(content);
    risky.exercises[0].question += '请填写学生手机号和家庭住址。';
    const edited = await secure(teacher, 'teacher', 'put', `/api/adaptations/${adaptationId}/content`).send(risky);
    expect(edited.status).toBe(200);
    expect(edited.body.item.content.quality.issues.some((item: any) => item.code === 'PRIVACY_RISK')).toBe(true);
    expect((await secure(teacher, 'teacher', 'post', `/api/adaptations/${adaptationId}/review`).send({ decision: 'approved' })).status).toBe(422);
    const corrected = await secure(teacher, 'teacher', 'put', `/api/adaptations/${adaptationId}/content`).send(content);
    expect(corrected.status).toBe(200);
    const rejected = await secure(teacher, 'teacher', 'post', `/api/adaptations/${adaptationId}/review`).send({ decision: 'rejected', reason: '' });
    expect(rejected.status).toBe(422);
    const approved = await secure(teacher, 'teacher', 'post', `/api/adaptations/${adaptationId}/review`).send({ decision: 'approved' });
    expect(approved.status).toBe(200);
    expect(approved.body.item.status).toBe('approved');
  });

  it('真实生成 DOCX、PPTX、中文 PDF，并记录采用反馈', async () => {
    for (const format of ['docx', 'pptx', 'pdf']) {
      const response = await teacher.get(`/api/adaptations/${adaptationId}/export/${format}`).buffer(true).parse((res, callback) => {
        const chunks: Buffer[] = []; res.on('data', (chunk) => chunks.push(chunk)); res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
      expect(response.status).toBe(200);
      expect(response.body.length).toBeGreaterThan(1000);
      expect(format === 'pdf' ? response.body.subarray(0, 4).toString() : response.body.subarray(0, 2).toString()).toBe(format === 'pdf' ? '%PDF' : 'PK');
    }
    const feedback = await secure(teacher, 'teacher', 'post', '/api/feedback').send({ adaptationId, adopted: true,
      prepMinutesBefore: 90, prepMinutesAfter: 45, editMinutes: 15, rating: 4, comment: '测试反馈，不作为真实试点结论。' });
    expect(feedback.status).toBe(201);
    const analytics = await teacher.get('/api/analytics');
    expect(analytics.body.feedback.sampleCount).toBe(1);
    expect(analytics.body.feedback.prepMinutesBefore).toBe(90);
    expect(analytics.body.quality.failedCount).toBe(0);
  });

  it('TRAI 问卷完整提交并产生可核对聚合结果', async () => {
    const response = await secure(teacher, 'teacher', 'post', '/api/surveys/survey-trai/responses').send({
      answers: { understand: 4, operation: 4, verification: 5, ethics: 5, integration: 4, reflection: 4 }, comment: '功能测试数据',
    });
    expect(response.status).toBe(201);
    const analytics = await teacher.get('/api/analytics');
    expect(analytics.body.trai.sampleCount).toBe(1);
    expect(analytics.body.trai.items).toHaveLength(6);
    expect(analytics.body.trai.overall).toBeCloseTo(4.333, 2);
  });
});

describe('任务取消、重试、超时和运维', () => {
  it('排队任务可以取消，失败任务可以重试并检测僵尸状态', async () => {
    const scene = { countryLanguage: '中文与意大利语', schoolNorms: '45分钟课时', learnerProfile: '混合水平',
      textbookLesson: '节日与家庭', teachingObjectives: '理解并表达', knowledgeRules: '题答一致', teacherRequirements: '分层活动', rightsSafety: '授权与隐私安全' };
    const created = await secure(teacher, 'teacher', 'post', '/api/adaptations').send({ classId: 'class-demo', lessonId: 'lesson-demo', title: '取消与重试测试', scene, resourceIds: ['resource-lesson'] });
    const taskId = created.body.taskId;
    expect((await secure(teacher, 'teacher', 'post', `/api/tasks/${taskId}/cancel`).send({})).body.item.status).toBe('cancelled');
    db.prepare("UPDATE tasks SET status='failed',error='测试失败' WHERE id=?").run(taskId);
    expect((await secure(teacher, 'teacher', 'post', `/api/tasks/${taskId}/retry`).send({})).body.item.status).toBe('queued');
    db.prepare("UPDATE tasks SET status='running',heartbeat_at=? WHERE id=?").run(new Date(Date.now() - 3600000).toISOString(), taskId);
    expect((await teacher.get(`/api/tasks/${taskId}`)).body.item.status).toBe('failed');
  });

  it('学校数据导出严格隔离，整库备份仅限独立运维账户', async () => {
    const admin = await schoolAdmin.get('/api/admin');
    expect(admin.status).toBe(200);
    expect(admin.body.users.length).toBeGreaterThanOrEqual(4);
    expect(admin.body.audits.length).toBeGreaterThan(5);
    expect(admin.body.model.configured).toBe(false);
    const schoolDenied = await secure(schoolAdmin, 'admin', 'post', '/api/admin/backup').send({});
    expect(schoolDenied.status).toBe(403);
    expect(schoolDenied.body.code).toBe('SYSTEM_OPERATOR_REQUIRED');
    const schoolExport = await secure(projectAdmin, 'project', 'post', '/api/admin/school-export').send({});
    expect(schoolExport.status).toBe(200);
    expect(schoolExport.body.schoolId).toBe('school-demo');
    expect(schoolExport.body.data.resources.every((item: any) => item.school_id === 'school-demo')).toBe(true);
    expect(schoolExport.body.data.members.some((item: any) => item.school_id === 'school-other')).toBe(false);
    expect(schoolExport.body.data.members.some((item: any) => 'password_hash' in item)).toBe(false);
    const backup = await secure(projectAdmin, 'project', 'post', '/api/admin/backup').send({});
    expect(backup.status).toBe(200);
    expect(backup.headers['content-disposition']).toContain('huawen-backup.db');
  });
});
