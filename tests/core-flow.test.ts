import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';

const testDb = path.resolve(`data/test-${randomUUID()}.db`);
process.env.DB_PATH = testDb;
process.env.SEED_DEMO = 'true';
process.env.MODEL_BASE_URL = '';
process.env.MODEL_API_KEY = '';
process.env.MODEL_NAME = '';

let app: any;
let db: any;
let admin: any;
let teacher: any;
let resourceAdmin: any;
let otherSchool: any;
let csrf = '';
let adaptationId = '';
let taskId = '';
let uploadedResourceId = '';

async function login(agent: any, email: string) {
  const response = await agent.post('/api/auth/login').send({ email, password: 'Huawen2026!' });
  expect(response.status).toBe(200);
  expect(response.body.user.email).toBe(email);
  return response.body.csrfToken as string;
}

function binaryParser(response: any, callback: (error: Error | null, body?: Buffer) => void) {
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
  response.on('error', (error: Error) => callback(error));
}

beforeAll(async () => {
  ({ app } = await import('../src/server/app.js'));
  ({ db } = await import('../src/server/db.js'));
  admin = request.agent(app);
  teacher = request.agent(app);
  resourceAdmin = request.agent(app);
  otherSchool = request.agent(app);
  csrf = await login(admin, 'admin@huawen.local');
});

afterAll(() => {
  if (uploadedResourceId) {
    const row = db.prepare('SELECT stored_name FROM resources WHERE id=?').get(uploadedResourceId) as { stored_name?: string } | undefined;
    if (row?.stored_name) rmSync(path.resolve('data/uploads', row.stored_name), { force: true });
  }
  db.close();
  for (const suffix of ['', '-wal', '-shm']) rmSync(`${testDb}${suffix}`, { force: true });
});

describe.sequential('华文智配核心业务闭环', () => {
  test('健康检查、会话认证与 CSRF 防护生效', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    const anonymous = await request(app).get('/api/auth/me');
    expect(anonymous.status).toBe(401);
    const missingCsrf = await admin.post('/api/classes').send({ name: '未授权班级' });
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.code).toBe('CSRF_INVALID');
    const me = await admin.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.schoolId).toBe('school-demo');
    const proxied = await admin.post('/api/classes').set('x-csrf-token', csrf)
      .set('Host', 'platform.example.test').set('Origin', 'https://platform.example.test').set('X-Forwarded-Proto', 'https')
      .send({ name: '可信代理测试班', country: '演示国别', homeLanguages: ['中文'], learnerProfile: '验证反向代理来源判断' });
    expect(proxied.status).toBe(201);
    expect(db.pragma('user_version', { simple: true })).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE version IN (1,2)').get().n).toBe(2);
  });

  test('教师上传默认待授权，资源管理员审核后才能检索', async () => {
    const teacherCsrf = await login(teacher, 'teacher@huawen.local');
    const uniqueText = `教师私有导入标记-${randomUUID()}`;
    const uploaded = await teacher.post('/api/resources')
      .set('x-csrf-token', teacherCsrf)
      .field('title', '教师上传准入测试')
      .field('resourceType', 'lesson')
      .field('sourceName', '自动化测试自编材料')
      .field('sourceVersion', '1.0')
      .field('rightsNote', '等待权利管理员确认')
      .field('goals', '课堂导入')
      .attach('file', Buffer.from(`课堂导入\n${uniqueText}：用于验证资源上传、授权与检索边界。`), 'teacher-note.txt');
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.item.rightsStatus).toBe('pending');
    expect(uploaded.body.item.reviewStatus).toBe('draft');
    uploadedResourceId = uploaded.body.item.id;

    const hidden = await admin.get('/api/resources/search').query({ q: uniqueText });
    expect(hidden.status).toBe(200);
    expect(hidden.body.items.some((item: any) => item.resourceId === uploadedResourceId)).toBe(false);

    const forbidden = await teacher.post(`/api/resources/${uploadedResourceId}/review`)
      .set('x-csrf-token', teacherCsrf)
      .send({ rightsStatus: 'authorized', rightsNote: '教师尝试自行授权', reviewStatus: 'approved' });
    expect(forbidden.status).toBe(403);

    const resourceCsrf = await login(resourceAdmin, 'resource@huawen.local');
    const reviewed = await resourceAdmin.post(`/api/resources/${uploadedResourceId}/review`)
      .set('x-csrf-token', resourceCsrf)
      .send({ rightsStatus: 'authorized', rightsNote: '自动化测试自编内容，授权用于测试', reviewStatus: 'approved' });
    expect(reviewed.status).toBe(200);
    expect(reviewed.body.item.rightsStatus).toBe('authorized');

    const visible = await admin.get('/api/resources/search').query({ q: uniqueText });
    expect(visible.status).toBe(200);
    expect(visible.body.items.length).toBeGreaterThan(0);
    expect(visible.body.items[0].resourceId).toBe(uploadedResourceId);
    expect(visible.body.items[0].keywordRank).toBeGreaterThan(0);
    expect(visible.body.items[0].vectorRank).toBeGreaterThan(0);
  });

  test('伪装扩展名和空文件不会进入资源库', async () => {
    const teacherCsrf = await login(teacher, 'teacher@huawen.local');
    const before = db.prepare('SELECT COUNT(*) AS n FROM resources').get().n;
    const disguised = await teacher.post('/api/resources').set('x-csrf-token', teacherCsrf)
      .field('title', '伪装文档').field('resourceType', 'document').field('sourceName', '安全测试')
      .field('sourceVersion', '1').field('rightsNote', '验证文件魔数')
      .attach('file', Buffer.from('这不是有效的 DOCX 文件'), 'fake.docx');
    expect(disguised.status).toBe(415);
    expect(disguised.body.code).toBe('FILE_SIGNATURE_INVALID');
    const empty = await teacher.post('/api/resources').set('x-csrf-token', teacherCsrf)
      .field('title', '空文本').field('resourceType', 'document').field('sourceName', '安全测试')
      .field('sourceVersion', '1').field('rightsNote', '验证空文件')
      .attach('file', Buffer.alloc(0), 'empty.txt');
    expect(empty.status).toBe(422);
    expect(db.prepare('SELECT COUNT(*) AS n FROM resources').get().n).toBe(before);
  });

  test('四智能体分步执行并保留可追溯草稿', async () => {
    const scene = {
      countryLanguage: '演示国别；家庭语言为意大利语；课堂以中文实践为主。',
      schoolNorms: '45分钟课时；使用学校统一课时与评价模板。',
      learnerProfile: '学生中文水平存在差异，需要基础、进阶与拓展分层。',
      textbookLesson: '校本演示教材｜第一单元｜节日与家庭。',
      teachingObjectives: '理解节日主题语段；运用家庭与节日词汇完成表达。',
      knowledgeRules: '题号唯一，题答对应，总分100分，引用定位到资源单元。',
      teacherRequirements: '生成可编辑课件、三层练习与课堂评价说明。',
      rightsSafety: '仅使用授权资源，不采集学生敏感信息，教师终审后使用。',
    };
    const created = await admin.post('/api/adaptations')
      .set('x-csrf-token', csrf)
      .send({ classId: 'class-demo', lessonId: 'lesson-demo', title: '自动化测试｜节日与家庭资源包', scene,
        resourceIds: ['resource-lesson', 'resource-culture', 'resource-assessment'] });
    expect(created.status).toBe(201);
    adaptationId = created.body.adaptationId;
    taskId = created.body.taskId;

    for (let step = 1; step <= 4; step += 1) {
      const result = await admin.post(`/api/tasks/${taskId}/step`).set('x-csrf-token', csrf).send({ expectedStep: step - 1 });
      expect(result.status).toBe(200);
      expect(result.body.item.currentStep).toBe(step);
      expect(result.body.item.progress).toBe(step * 25);
    }
    const staleStep = await admin.post(`/api/tasks/${taskId}/step`).set('x-csrf-token', csrf).send({ expectedStep: 2 });
    expect(staleStep.status).toBe(409);
    expect(staleStep.body.code).toBe('TASK_STEP_CONFLICT');
    const detail = await admin.get(`/api/adaptations/${adaptationId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.item.status).toBe('review');
    expect(detail.body.item.content.slides.length).toBeGreaterThan(0);
    expect(detail.body.item.content.exercises).toHaveLength(3);
    expect(detail.body.item.content.citations.length).toBeGreaterThan(0);
    expect(detail.body.item.content.provider).toBe('local-template');
    expect(detail.body.item.content.quality.issues.filter((issue: any) => issue.severity === 'blocker')).toHaveLength(0);

    const earlyExport = await admin.get(`/api/adaptations/${adaptationId}/export/docx`);
    expect(earlyExport.status).toBe(409);
  });

  test('质量阻断、教师修改、终审与三种真实文件导出', async () => {
    const original = (await admin.get(`/api/adaptations/${adaptationId}`)).body.item.content;
    const invalidExercises = structuredClone(original.exercises);
    invalidExercises[1].id = invalidExercises[0].id;
    const invalidated = await admin.put(`/api/adaptations/${adaptationId}/content`)
      .set('x-csrf-token', csrf).send({ exercises: invalidExercises });
    expect(invalidated.status).toBe(200);
    expect(invalidated.body.item.content.quality.issues.some((issue: any) => issue.code === 'DUPLICATE_ID' && issue.severity === 'blocker')).toBe(true);
    const blockedReview = await admin.post(`/api/adaptations/${adaptationId}/review`)
      .set('x-csrf-token', csrf).send({ decision: 'approved', reason: '' });
    expect(blockedReview.status).toBe(422);

    const restored = await admin.put(`/api/adaptations/${adaptationId}/content`)
      .set('x-csrf-token', csrf).send({ exercises: original.exercises });
    expect(restored.status).toBe(200);
    const resourceCsrf = await login(resourceAdmin, 'resource@huawen.local');
    const revoked = await resourceAdmin.post('/api/resources/resource-lesson/review').set('x-csrf-token', resourceCsrf)
      .send({ rightsStatus: 'restricted', rightsNote: '回归测试：终审前撤权', reviewStatus: 'rejected' });
    expect(revoked.status).toBe(200);
    const blockedByRevocation = await admin.post(`/api/adaptations/${adaptationId}/review`).set('x-csrf-token', csrf)
      .send({ decision: 'approved', reason: '' });
    expect(blockedByRevocation.status).toBe(422);
    const restoredRights = await resourceAdmin.post('/api/resources/resource-lesson/review').set('x-csrf-token', resourceCsrf)
      .send({ rightsStatus: 'authorized', rightsNote: '本地演示自编内容，仅用于功能验证', reviewStatus: 'approved' });
    expect(restoredRights.status).toBe(200);
    const approved = await admin.post(`/api/adaptations/${adaptationId}/review`)
      .set('x-csrf-token', csrf).send({ decision: 'approved', reason: '' });
    expect(approved.status).toBe(200);
    expect(approved.body.item.status).toBe('approved');

    for (const format of ['docx', 'pptx', 'pdf']) {
      const exported = await admin.get(`/api/adaptations/${adaptationId}/export/${format}`).buffer().parse(binaryParser);
      expect(exported.status, `${format} 导出状态`).toBe(200);
      expect(Buffer.isBuffer(exported.body)).toBe(true);
      expect(exported.body.length, `${format} 文件大小`).toBeGreaterThan(1000);
      if (format === 'pdf') expect(exported.body.subarray(0, 4).toString()).toBe('%PDF');
      else expect(exported.body.subarray(0, 2).toString()).toBe('PK');
    }
    await resourceAdmin.post('/api/resources/resource-lesson/review').set('x-csrf-token', resourceCsrf)
      .send({ rightsStatus: 'restricted', rightsNote: '回归测试：导出前撤权', reviewStatus: 'rejected' });
    const exportAfterRevoke = await admin.get(`/api/adaptations/${adaptationId}/export/docx`);
    expect(exportAfterRevoke.status).toBe(422);
    await resourceAdmin.post('/api/resources/resource-lesson/review').set('x-csrf-token', resourceCsrf)
      .send({ rightsStatus: 'authorized', rightsNote: '本地演示自编内容，仅用于功能验证', reviewStatus: 'approved' });
    const versions = await admin.get(`/api/adaptations/${adaptationId}/versions`);
    expect(versions.body.items.length).toBeGreaterThanOrEqual(9);
    expect(versions.body.items.some((item: any) => item.versionType === 'teacher_approved')).toBe(true);
    expect(versions.body.items.filter((item: any) => item.versionType === 'exported')).toHaveLength(3);
  }, 45000);

  test('调研反馈、评价样本与跨学校隔离均有效', async () => {
    const feedback = await admin.post('/api/feedback').set('x-csrf-token', csrf).send({
      adaptationId, adopted: true, prepMinutesBefore: 90, prepMinutesAfter: 45, editMinutes: 20, rating: 4,
      comment: '自动化功能验证样本，不作为真实教学效果结论。',
    });
    expect(feedback.status).toBe(201);
    const surveys = await admin.get('/api/surveys');
    const survey = surveys.body.items[0];
    const answers = Object.fromEntries(survey.questions.map((question: any) => [question.id, 4]));
    const response = await admin.post(`/api/surveys/${survey.id}/responses`).set('x-csrf-token', csrf).send({ answers, comment: '功能验证样本' });
    expect(response.status).toBe(201);
    const analytics = await admin.get('/api/analytics');
    expect(analytics.body.feedback.sampleCount).toBe(1);
    expect(analytics.body.feedback.adoptionRate).toBe(1);
    expect(analytics.body.trai.sampleCount).toBe(1);
    expect(analytics.body.quality.failedCount).toBe(0);

    const otherCsrf = await login(otherSchool, 'other@huawen.local');
    const foreignDetail = await otherSchool.get(`/api/adaptations/${adaptationId}`);
    expect(foreignDetail.status).toBe(404);
    const foreignExport = await otherSchool.get(`/api/adaptations/${adaptationId}/export/docx`);
    expect(foreignExport.status).toBe(404);
    const foreignTask = await otherSchool.post(`/api/tasks/${taskId}/step`).set('x-csrf-token', otherCsrf).send({ expectedStep: 3 });
    expect(foreignTask.status).toBe(404);
    const foreignSearch = await otherSchool.get('/api/resources/search').query({ q: '节日主题课时设计' });
    expect(foreignSearch.body.items).toHaveLength(0);
  });
});
