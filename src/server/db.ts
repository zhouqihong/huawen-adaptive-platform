import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const databasePath = path.resolve(process.env.DB_PATH || './data/huawen.db');
mkdirSync(path.dirname(databasePath), { recursive: true });
export const db = new Database(databasePath);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

export const id = (prefix: string) => `${prefix}_${randomUUID()}`;
export const nowIso = () => new Date().toISOString();
export const parseJson = <T>(value: string, fallback: T): T => {
  try { return JSON.parse(value) as T; } catch { return fallback; }
};

db.exec(`
CREATE TABLE IF NOT EXISTS schools (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), school_id TEXT NOT NULL REFERENCES schools(id),
  role TEXT NOT NULL CHECK(role IN ('school_admin','teacher','resource_admin','project_admin')),
  UNIQUE(user_id, school_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), title TEXT NOT NULL,
  resource_type TEXT NOT NULL, source_name TEXT NOT NULL, source_version TEXT NOT NULL,
  rights_status TEXT NOT NULL CHECK(rights_status IN ('authorized','pending','restricted')),
  rights_note TEXT NOT NULL, review_status TEXT NOT NULL CHECK(review_status IN ('draft','approved','rejected')),
  language TEXT NOT NULL, country TEXT NOT NULL, level TEXT NOT NULL, goals_json TEXT NOT NULL,
  stored_name TEXT NOT NULL, original_name TEXT NOT NULL, mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resource_units (
  id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL, heading TEXT NOT NULL, content TEXT NOT NULL, keywords_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resource_dependencies (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  target_resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE, relation TEXT NOT NULL,
  UNIQUE(resource_id, target_resource_id, relation)
);
CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), name TEXT NOT NULL,
  country TEXT NOT NULL, home_languages_json TEXT NOT NULL, learner_profile TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), class_id TEXT NOT NULL REFERENCES classes(id),
  title TEXT NOT NULL, textbook TEXT NOT NULL, unit_name TEXT NOT NULL, duration_minutes INTEGER NOT NULL,
  objectives TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS adaptations (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), class_id TEXT NOT NULL REFERENCES classes(id),
  lesson_id TEXT NOT NULL REFERENCES lessons(id), title TEXT NOT NULL, status TEXT NOT NULL,
  scene_json TEXT NOT NULL, resource_ids_json TEXT NOT NULL, content_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id), review_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS adaptation_versions (
  id TEXT PRIMARY KEY, adaptation_id TEXT NOT NULL REFERENCES adaptations(id) ON DELETE CASCADE,
  version_no INTEGER NOT NULL, version_type TEXT NOT NULL, content_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(adaptation_id, version_no)
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), adaptation_id TEXT NOT NULL REFERENCES adaptations(id) ON DELETE CASCADE,
  status TEXT NOT NULL, current_step INTEGER NOT NULL DEFAULT 0, total_steps INTEGER NOT NULL DEFAULT 4,
  step_name TEXT NOT NULL DEFAULT '等待执行', progress INTEGER NOT NULL DEFAULT 0,
  cancel_requested INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
  lease_owner TEXT NOT NULL DEFAULT '', lease_expires_at TEXT NOT NULL DEFAULT '',
  heartbeat_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS task_logs (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  level TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), adaptation_id TEXT NOT NULL REFERENCES adaptations(id),
  teacher_id TEXT NOT NULL REFERENCES users(id), adopted INTEGER NOT NULL, prep_minutes_before REAL NOT NULL,
  prep_minutes_after REAL NOT NULL, edit_minutes REAL NOT NULL, rating INTEGER NOT NULL,
  comment TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), title TEXT NOT NULL,
  survey_type TEXT NOT NULL, questions_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS survey_responses (
  id TEXT PRIMARY KEY, survey_id TEXT NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL REFERENCES schools(id), respondent_id TEXT NOT NULL REFERENCES users(id),
  answers_json TEXT NOT NULL, comment TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(survey_id, respondent_id)
);
CREATE TABLE IF NOT EXISTS model_usage (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL REFERENCES schools(id), task_id TEXT NOT NULL,
  provider TEXT NOT NULL, model_name TEXT NOT NULL, prompt_tokens INTEGER NOT NULL,
  completion_tokens INTEGER NOT NULL, latency_ms INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, school_id TEXT NOT NULL, user_id TEXT NOT NULL, action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_resources_school_review ON resources(school_id, rights_status, review_status);
CREATE INDEX IF NOT EXISTS idx_units_resource ON resource_units(resource_id, ordinal);
CREATE INDEX IF NOT EXISTS idx_tasks_school ON tasks(school_id, status);
CREATE INDEX IF NOT EXISTS idx_adaptations_school ON adaptations(school_id, status);
CREATE INDEX IF NOT EXISTS idx_audit_school ON audit_logs(school_id, created_at);
`);

function migrateDatabase() {
  const taskColumns = db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>;
  const names = new Set(taskColumns.map((column) => column.name));
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
    )`);
    if (!names.has('lease_owner')) db.exec("ALTER TABLE tasks ADD COLUMN lease_owner TEXT NOT NULL DEFAULT ''");
    if (!names.has('lease_expires_at')) db.exec("ALTER TABLE tasks ADD COLUMN lease_expires_at TEXT NOT NULL DEFAULT ''");
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_classes_school_created ON classes(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_lessons_school_class_created ON lessons(school_id, class_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_lessons_school_created ON lessons(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tasks_adaptation_created ON tasks(adaptation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_tasks_school_created ON tasks(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_feedback_school ON feedback(school_id);
      CREATE INDEX IF NOT EXISTS idx_task_logs_task_created ON task_logs(task_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions(user_id, expires_at);
      CREATE INDEX IF NOT EXISTS idx_memberships_school ON memberships(school_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_adaptation_versions_adaptation ON adaptation_versions(adaptation_id, version_no DESC);
      CREATE INDEX IF NOT EXISTS idx_resources_school_created ON resources(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_adaptations_school_created ON adaptations(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_model_usage_school_created ON model_usage(school_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_survey_responses_school ON survey_responses(school_id, survey_id);
    `);
    db.prepare('INSERT OR IGNORE INTO schema_migrations (version,name,applied_at) VALUES (1,?,?)')
      .run('task_leases_and_query_indexes', nowIso());
    db.prepare('INSERT OR IGNORE INTO schema_migrations (version,name,applied_at) VALUES (2,?,?)')
      .run('resource_listing_indexes', nowIso());
    db.pragma('user_version = 2');
  })();
}

migrateDatabase();

export function audit(input: {
  schoolId: string; userId: string; action: string; entityType: string; entityId: string; detail?: unknown;
}) {
  db.prepare(`INSERT INTO audit_logs (id,school_id,user_id,action,entity_type,entity_id,detail_json,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(id('audit'), input.schoolId, input.userId, input.action, input.entityType,
    input.entityId, JSON.stringify(input.detail || {}), nowIso());
}

export function saveVersion(adaptationId: string, userId: string, type: string, content: unknown, note: string) {
  const next = (db.prepare('SELECT COALESCE(MAX(version_no),0)+1 AS n FROM adaptation_versions WHERE adaptation_id=?')
    .get(adaptationId) as { n: number }).n;
  db.prepare(`INSERT INTO adaptation_versions (id,adaptation_id,version_no,version_type,content_json,created_by,note,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(id('ver'), adaptationId, next, type, JSON.stringify(content), userId, note, nowIso());
}

function seedDemo() {
  if (process.env.SEED_DEMO !== 'true' || process.env.NODE_ENV === 'production') return;
  if ((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n > 0) return;
  const createdAt = nowIso();
  const hash = bcrypt.hashSync('Huawen2026!', 10);
  const transaction = db.transaction(() => {
    db.prepare('INSERT INTO schools (id,name,country,created_at) VALUES (?,?,?,?)').run('school-demo', '演示华校', '演示环境', createdAt);
    db.prepare('INSERT INTO schools (id,name,country,created_at) VALUES (?,?,?,?)').run('school-other', '隔离测试学校', '演示环境', createdAt);
    const users = [
      ['user-admin', 'admin@huawen.local', '学校管理员'],
      ['user-teacher', 'teacher@huawen.local', '华文教师'],
      ['user-resource', 'resource@huawen.local', '资源管理员'],
      ['user-project', 'project@huawen.local', '项目管理员'],
      ['user-other', 'other@huawen.local', '外校教师'],
    ];
    const insertUser = db.prepare('INSERT INTO users (id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)');
    users.forEach(([userId, email, name]) => insertUser.run(userId, email, name, hash, createdAt));
    const insertMember = db.prepare('INSERT INTO memberships (id,user_id,school_id,role) VALUES (?,?,?,?)');
    insertMember.run('member-admin', 'user-admin', 'school-demo', 'school_admin');
    insertMember.run('member-teacher', 'user-teacher', 'school-demo', 'teacher');
    insertMember.run('member-resource', 'user-resource', 'school-demo', 'resource_admin');
    insertMember.run('member-project', 'user-project', 'school-demo', 'project_admin');
    insertMember.run('member-other', 'user-other', 'school-other', 'teacher');
    db.prepare(`INSERT INTO classes (id,school_id,name,country,home_languages_json,learner_profile,created_at)
      VALUES (?,?,?,?,?,?,?)`).run('class-demo', 'school-demo', '七年级混合班', '演示国别', JSON.stringify(['意大利语', '普通话']),
      '12—13岁；中文水平存在差异；需要基础与进阶分层任务。仅作本地演示。', createdAt);
    db.prepare(`INSERT INTO lessons (id,school_id,class_id,title,textbook,unit_name,duration_minutes,objectives,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run('lesson-demo', 'school-demo', 'class-demo', '节日与家庭', '校本演示教材',
      '第一单元', 45, '理解节日主题语段；运用家庭与节日词汇完成口头和书面表达。', createdAt);
    const resources = [
      {
        id: 'resource-lesson', title: '节日主题课时设计（演示）', type: 'lesson', version: '1.0', review: 'approved', rights: 'authorized',
        content: '课时目标\n学生能够识别节日与家庭主题的核心词语，理解简短语段，并在教师引导下完成个人表达。\n导入活动\n教师展示节日情境，引导学生说出家庭活动。教师根据学生反应调整媒介语支持。\n分层练习\n基础层完成词语匹配，进阶层完成句子补全，拓展层围绕家庭节日经历写简短语段。'
      },
      {
        id: 'resource-culture', title: '文化对比教学提示（演示）', type: 'culture', version: '1.0', review: 'approved', rights: 'authorized',
        content: '文化适配原则\n文化比较应从学生可观察的生活经验出发，避免将任何群体描述为单一、固定的文化类型。\n课堂提问\n请学生比较不同家庭节日安排的相同点与差异，允许学生选择不披露私人家庭信息。\n语言支持\n为需要支持的学生提供词汇卡和句型框架，为水平较高的学生增加解释原因的任务。'
      },
      {
        id: 'resource-assessment', title: '课堂练习与评价规则（演示）', type: 'assessment', version: '1.0', review: 'approved', rights: 'authorized',
        content: '评价规则\n练习必须有唯一题号，题目与答案一一对应。总分应等于各题分值之和。\n基础任务\n从课时目标范围内选择词语，完成匹配与释义。\n进阶任务\n根据语段信息补全句子，答案应能在所引用的教学资源中找到依据。'
      },
      {
        id: 'resource-pending', title: '待授权教师资料（演示）', type: 'document', version: '草稿', review: 'draft', rights: 'pending',
        content: '这份资料用于验证资源准入边界。未经权利确认和教学审核，不得进入正式检索、适配或导出。'
      },
    ];
    const insertResource = db.prepare(`INSERT INTO resources
      (id,school_id,title,resource_type,source_name,source_version,rights_status,rights_note,review_status,language,country,level,goals_json,stored_name,original_name,mime_type,size_bytes,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const insertUnit = db.prepare('INSERT INTO resource_units (id,resource_id,ordinal,heading,content,keywords_json) VALUES (?,?,?,?,?,?)');
    resources.forEach((resource) => {
      insertResource.run(resource.id, 'school-demo', resource.title, resource.type, '平台演示自编材料', resource.version,
        resource.rights, resource.rights === 'authorized' ? '本地演示自编内容，仅用于功能验证' : '等待权利确认', resource.review,
        '中文', '通用', '初中', JSON.stringify(['节日主题', '分层教学', '文化适配']), '', `${resource.title}.txt`, 'text/plain',
        Buffer.byteLength(resource.content), 'user-resource', createdAt, createdAt);
      resource.content.split('\n').forEach((line, index) => {
        const [heading, ...rest] = line.split('：');
        insertUnit.run(`${resource.id}-unit-${index + 1}`, resource.id, index + 1, heading.slice(0, 60), line,
          JSON.stringify((line.match(/[\u4e00-\u9fff]{2}/g) || []).slice(0, 30)));
      });
    });
    const questions = [
      { id: 'understand', text: '我清楚智能体可以协助什么、不能代替教师决定什么。' },
      { id: 'operation', text: '我能够独立完成检索、场景配置、修改与审核。' },
      { id: 'verification', text: '我会核查来源、答案、权利状态和文化表达。' },
      { id: 'ethics', text: '我了解学生隐私、资源授权与人工终审要求。' },
      { id: 'integration', text: '我能够把平台资源包融入现有备课流程。' },
      { id: 'reflection', text: '我能够记录并分析智能体产出中的问题。' },
    ];
    db.prepare('INSERT INTO surveys (id,school_id,title,survey_type,questions_json,active,created_at) VALUES (?,?,?,?,?,1,?)')
      .run('survey-trai', 'school-demo', '华文教师 AI 素养与教学适配反馈', 'TRAI', JSON.stringify(questions), createdAt);
  });
  transaction();
}

seedDemo();

export function assertProductionSafety() {
  if (process.env.NODE_ENV !== 'production') return;
  const demoAccount = db.prepare("SELECT email FROM users WHERE email LIKE '%@huawen.local' LIMIT 1").get();
  if (demoAccount) throw new Error('生产环境检测到演示账户，请删除或迁移后再启动服务。');
}

export function demoModeEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO === 'true';
}
