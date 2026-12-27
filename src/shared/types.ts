export type Role = 'school_admin' | 'teacher' | 'resource_admin' | 'project_admin';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  schoolId: string;
  schoolName: string;
}

export interface SessionPayload {
  user: AuthUser;
  csrfToken: string;
}

export interface SceneConfig {
  countryLanguage: string;
  schoolNorms: string;
  learnerProfile: string;
  textbookLesson: string;
  teachingObjectives: string;
  knowledgeRules: string;
  teacherRequirements: string;
  rightsSafety: string;
}

export const sceneFields: Array<{ key: keyof SceneConfig; label: string; hint: string }> = [
  { key: 'countryLanguage', label: '国别语言', hint: '所在国家、学生家庭语言与课堂媒介语' },
  { key: 'schoolNorms', label: '学校规范', hint: '课时长度、校本模板与表达规范' },
  { key: 'learnerProfile', label: '班级学情', hint: '年龄、水平、学习特点与分层需求' },
  { key: 'textbookLesson', label: '教材课时', hint: '教材版本、单元与课时范围' },
  { key: 'teachingObjectives', label: '教学目标', hint: '语言知识、技能与文化目标' },
  { key: 'knowledgeRules', label: '知识规则', hint: '词汇语法边界、答案规则与评价标准' },
  { key: 'teacherRequirements', label: '教师要求', hint: '活动形式、练习数量与课堂组织要求' },
  { key: 'rightsSafety', label: '权利安全', hint: '资源授权、隐私与未成年人保护要求' },
];

export type ResourceItem = {
  id: string;
  schoolId: string;
  title: string;
  resourceType: string;
  sourceName: string;
  sourceVersion: string;
  rightsStatus: 'authorized' | 'pending' | 'restricted';
  rightsNote: string;
  reviewStatus: 'draft' | 'approved' | 'rejected';
  language: string;
  country: string;
  level: string;
  goals: string[];
  originalName: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type ResourceUnit = {
  id: string;
  resourceId: string;
  ordinal: number;
  heading: string;
  content: string;
  keywords: string[];
};

export type SearchResult = {
  resourceId: string;
  unitId: string;
  title: string;
  heading: string;
  snippet: string;
  sourceName: string;
  sourceVersion: string;
  keywordRank: number;
  vectorRank: number;
  rrfScore: number;
};

export type ClassInfo = {
  id: string;
  schoolId: string;
  name: string;
  country: string;
  homeLanguages: string[];
  learnerProfile: string;
  createdAt: string;
};

export type Lesson = {
  id: string;
  schoolId: string;
  classId: string;
  title: string;
  textbook: string;
  unitName: string;
  durationMinutes: number;
  objectives: string;
  createdAt: string;
};

export type Exercise = {
  id: string;
  level: '基础' | '进阶' | '拓展';
  question: string;
  answer: string;
  score: number;
  sourceUnitIds: string[];
};

export type Slide = {
  title: string;
  bullets: string[];
  sourceUnitIds: string[];
};

export type QualityIssue = {
  code: string;
  severity: 'info' | 'warning' | 'blocker';
  message: string;
  target?: string;
};

export type AdaptationContent = {
  lessonDesign: {
    title: string;
    overview: string;
    objectives: string[];
    activities: Array<{ stage: string; minutes: number; instruction: string }>;
  };
  slides: Slide[];
  exercises: Exercise[];
  culturalNotes: string[];
  quality: {
    issues: QualityIssue[];
    contentAccuracy: number;
    answerAccuracy: number;
    crossCarrierConsistency: number;
  };
  provider: 'local-template' | 'openai-compatible';
  citations: SearchResult[];
};

export type Adaptation = {
  id: string;
  schoolId: string;
  classId: string;
  lessonId: string;
  title: string;
  status: 'draft' | 'queued' | 'running' | 'validating' | 'review' | 'approved' | 'rejected' | 'exported' | 'cancelled' | 'failed';
  scene: SceneConfig;
  resourceIds: string[];
  content: AdaptationContent;
  createdBy: string;
  reviewReason: string;
  createdAt: string;
  updatedAt: string;
};

export type Task = {
  id: string;
  schoolId: string;
  adaptationId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  currentStep: number;
  totalSteps: number;
  stepName: string;
  progress: number;
  cancelRequested: number;
  error: string;
  heartbeatAt: string;
  createdAt: string;
  updatedAt: string;
};
