import type { AdaptationContent, QualityIssue } from '../shared/types.js';

export function validateContent(content: AdaptationContent, resourcesAuthorized: boolean) {
  const issues: QualityIssue[] = [];
  if (!resourcesAuthorized) issues.push({ code: 'RIGHTS_BLOCKED', severity: 'blocker', message: '关联资源存在未授权或未通过教学审核的情况。' });
  const exercises = content.exercises || [];
  const identifiers = new Set<string>();
  let scoreTotal = 0;
  exercises.forEach((exercise) => {
    if (identifiers.has(exercise.id)) issues.push({ code: 'DUPLICATE_ID', severity: 'blocker', message: `题号 ${exercise.id} 重复。`, target: exercise.id });
    identifiers.add(exercise.id);
    if (!exercise.answer?.trim()) issues.push({ code: 'MISSING_ANSWER', severity: 'blocker', message: `题目 ${exercise.id} 缺少答案或评价规则。`, target: exercise.id });
    if (!exercise.sourceUnitIds?.length) issues.push({ code: 'MISSING_CITATION', severity: 'warning', message: `题目 ${exercise.id} 未关联来源单元。`, target: exercise.id });
    scoreTotal += Number(exercise.score) || 0;
  });
  if (exercises.length && scoreTotal !== 100) issues.push({ code: 'SCORE_MISMATCH', severity: 'warning', message: `练习总分为 ${scoreTotal}，建议核对是否应为 100 分。` });
  const serialized = JSON.stringify(content);
  const privacyPattern = /(身份证号|护照号码|学生手机号|家庭住址|\b1[3-9]\d{9}\b)/;
  if (privacyPattern.test(serialized)) issues.push({ code: 'PRIVACY_RISK', severity: 'blocker', message: '内容疑似包含个人敏感信息，请去标识化后再审核。' });
  if (!content.citations?.length) issues.push({ code: 'NO_SOURCES', severity: 'blocker', message: '资源包没有可追溯的授权资源引用。' });
  if ((content.slides || []).some((slide) => !slide.sourceUnitIds?.length)) {
    issues.push({ code: 'SLIDE_SOURCE_MISSING', severity: 'warning', message: '部分课件页面缺少来源关联。' });
  }
  const blockerCount = issues.filter((issue) => issue.severity === 'blocker').length;
  const warningCount = issues.filter((issue) => issue.severity === 'warning').length;
  return {
    issues,
    contentAccuracy: content.citations?.length ? Math.max(0, 100 - warningCount * 5 - blockerCount * 30) : 0,
    answerAccuracy: exercises.length && exercises.every((exercise) => exercise.answer?.trim()) ? 100 : 0,
    crossCarrierConsistency: Math.max(0, 100 - issues.filter((issue) => ['DUPLICATE_ID', 'MISSING_ANSWER', 'SCORE_MISMATCH'].includes(issue.code)).length * 25),
  };
}
