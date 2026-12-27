import path from 'node:path';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';

process.env.NODE_ENV = 'test';
process.env.SEED_DEMO = 'true';
process.env.DB_PATH = path.resolve('data/qa-risk-probes.db');

const { app } = await import('../src/server/app.js');
const { db, id, nowIso } = await import('../src/server/db.js');
const { hybridSearch } = await import('../src/server/retrieval.js');
const { default: request } = await import('supertest');
const { default: Database } = await import('better-sqlite3');

async function login(email: string) {
  const agent = request.agent(app);
  const response = await agent.post('/api/auth/login').send({ email, password: 'Huawen2026!' });
  if (response.status !== 200) throw new Error(`登录失败：${email}`);
  return { agent, csrf: response.body.csrfToken as string };
}

const admin = await login('admin@huawen.local');
const scene = {
  countryLanguage: '演示国别；课堂中文为主', schoolNorms: '45分钟；使用校本模板',
  learnerProfile: '混合水平；需要分层支架', textbookLesson: '校本教材；第一单元',
  teachingObjectives: '理解主题语段；完成口头表达', knowledgeRules: '题号唯一；题答对应；来源可追溯',
  teacherRequirements: '包含课件与分层练习', rightsSafety: '仅使用授权资源；不采集敏感信息',
};
const created = await admin.agent.post('/api/adaptations').set('x-csrf-token', admin.csrf).send({
  classId: 'class-demo', lessonId: 'lesson-demo', title: '撤权导出风险探针', scene,
  resourceIds: ['resource-lesson', 'resource-culture', 'resource-assessment'],
});
for (let step = 0; step < 4; step += 1) {
  const executed = await admin.agent.post(`/api/tasks/${created.body.taskId}/step`).set('x-csrf-token', admin.csrf).send({ expectedStep: step });
  if (executed.status !== 200 || executed.body.item.status === 'failed') throw new Error(`步骤 ${step + 1} 失败`);
}
const approved = await admin.agent.post(`/api/adaptations/${created.body.adaptationId}/review`).set('x-csrf-token', admin.csrf).send({ decision: 'approved', reason: '' });
const revoked = await admin.agent.post('/api/resources/resource-lesson/review').set('x-csrf-token', admin.csrf).send({
  rightsStatus: 'restricted', rightsNote: '风险探针：审核后撤销授权', reviewStatus: 'rejected',
});
const exportAfterRevoke = await admin.agent.get(`/api/adaptations/${created.body.adaptationId}/export/docx`);

const proxyWrite = await admin.agent.post('/api/classes').set('x-csrf-token', admin.csrf)
  .set('Host', 'platform.example.test').set('Origin', 'https://platform.example.test').set('X-Forwarded-Proto', 'https')
  .send({ name: '代理探针班', country: '演示国别', homeLanguages: ['中文'], learnerProfile: '仅验证代理来源判断' });

const schoolDenied = await admin.agent.post('/api/admin/backup').set('x-csrf-token', admin.csrf).send({});
const schoolExport = await admin.agent.post('/api/admin/school-export').set('x-csrf-token', admin.csrf).send({});
const project = await login('project@huawen.local');
const binaryParser = (response: any, callback: (error: Error | null, body?: Buffer) => void) => {
  const chunks: Buffer[] = [];
  response.on('data', (chunk: Buffer) => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
};
const backup = await project.agent.post('/api/admin/backup').set('x-csrf-token', project.csrf).buffer(true).parse(binaryParser);
let backupSchools: string[] = [];
if (backup.status === 200 && Buffer.isBuffer(backup.body)) {
  const backupPath = path.resolve('data/qa-downloaded-backup.db');
  writeFileSync(backupPath, backup.body);
  const copy = new Database(backupPath, { readonly: true });
  backupSchools = (copy.prepare('SELECT id FROM schools ORDER BY id').all() as Array<{ id: string }>).map((row) => row.id);
  copy.close();
}

const resourceId = id('perf');
const timestamp = nowIso();
db.prepare(`INSERT INTO resources (id,school_id,title,resource_type,source_name,source_version,rights_status,rights_note,review_status,language,country,level,goals_json,stored_name,original_name,mime_type,size_bytes,created_by,created_at,updated_at)
  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(resourceId, 'school-demo', '检索性能探针', 'document', '本地合成数据', '1.0', 'authorized', '仅临时测试', 'approved', '中文', '通用', '初中', '[]', '', 'perf.txt', 'text/plain', 0, 'user-admin', timestamp, timestamp);
const insertUnit = db.prepare('INSERT INTO resource_units (id,resource_id,ordinal,heading,content,keywords_json) VALUES (?,?,?,?,?,?)');
db.transaction(() => {
  for (let index = 0; index < 5000; index += 1) {
    const content = `第${index}个教学单元，包含节日、家庭、分层练习与课堂评价等合成文本，用于本地性能测量。`;
    insertUnit.run(id('perfunit'), resourceId, index + 1, `教学单元${index}`, content, '[]');
  }
})();
const retrievalStart = performance.now();
const retrievalResults = hybridSearch('school-demo', '节日 家庭 分层练习', 10);
const retrievalMs = performance.now() - retrievalStart;
const warmStart = performance.now();
hybridSearch('school-demo', '节日 家庭 分层练习', 10);
const warmRetrievalMs = performance.now() - warmStart;

console.log(JSON.stringify({
  rightsRevocation: { approveStatus: approved.status, revokeStatus: revoked.status, exportStatusAfterRevoke: exportAfterRevoke.status },
  reverseProxy: { status: proxyWrite.status, code: proxyWrite.body.code },
  tenantBackup: { schoolRoleStatus: schoolDenied.status, schoolExportStatus: schoolExport.status,
    schoolExportIds: schoolExport.body.data?.resources.map((item: any) => item.school_id),
    operatorStatus: backup.status, bytes: Buffer.isBuffer(backup.body) ? backup.body.length : 0, schools: backupSchools },
  syntheticRetrieval: { units: 5009, coldMs: Math.round(retrievalMs), warmMs: Math.round(warmRetrievalMs), results: retrievalResults.length, heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) },
  database: { userVersion: db.pragma('user_version', { simple: true }), foreignKeys: db.pragma('foreign_keys', { simple: true }) },
}, null, 2));
assert.equal(exportAfterRevoke.status, 422);
assert.equal(proxyWrite.status, 201);
assert.equal(schoolDenied.status, 403);
assert.equal(schoolExport.status, 200);
assert.ok(schoolExport.body.data.resources.every((item: any) => item.school_id === 'school-demo'));
assert.ok(schoolExport.body.data.members.every((item: any) => item.school_id === 'school-demo' && !('password_hash' in item)));
assert.equal(db.pragma('user_version', { simple: true }), 2);
db.close();
