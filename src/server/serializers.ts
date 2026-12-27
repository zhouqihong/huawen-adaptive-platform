import { parseJson } from './db.js';
import type { Adaptation, AdaptationContent, ClassInfo, Lesson, ResourceItem, ResourceUnit, SceneConfig, Task } from '../shared/types.js';

export const emptyScene = (): SceneConfig => ({
  countryLanguage: '', schoolNorms: '', learnerProfile: '', textbookLesson: '',
  teachingObjectives: '', knowledgeRules: '', teacherRequirements: '', rightsSafety: '',
});

export const emptyContent = (): AdaptationContent => ({
  lessonDesign: { title: '', overview: '', objectives: [], activities: [] }, slides: [], exercises: [], culturalNotes: [],
  quality: { issues: [], contentAccuracy: 0, answerAccuracy: 0, crossCarrierConsistency: 0 },
  provider: 'local-template', citations: [],
});

export function mapResource(row: any): ResourceItem {
  return {
    id: row.id, schoolId: row.school_id, title: row.title, resourceType: row.resource_type,
    sourceName: row.source_name, sourceVersion: row.source_version, rightsStatus: row.rights_status,
    rightsNote: row.rights_note, reviewStatus: row.review_status, language: row.language, country: row.country,
    level: row.level, goals: parseJson<string[]>(row.goals_json, []), originalName: row.original_name,
    createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

export function mapUnit(row: any): ResourceUnit {
  return { id: row.id, resourceId: row.resource_id, ordinal: row.ordinal, heading: row.heading,
    content: row.content, keywords: parseJson<string[]>(row.keywords_json, []) };
}

export function mapClass(row: any): ClassInfo {
  return { id: row.id, schoolId: row.school_id, name: row.name, country: row.country,
    homeLanguages: parseJson<string[]>(row.home_languages_json, []), learnerProfile: row.learner_profile, createdAt: row.created_at };
}

export function mapLesson(row: any): Lesson {
  return { id: row.id, schoolId: row.school_id, classId: row.class_id, title: row.title, textbook: row.textbook,
    unitName: row.unit_name, durationMinutes: row.duration_minutes, objectives: row.objectives, createdAt: row.created_at };
}

export function mapAdaptation(row: any): Adaptation {
  return { id: row.id, schoolId: row.school_id, classId: row.class_id, lessonId: row.lesson_id, title: row.title,
    status: row.status, scene: parseJson(row.scene_json, emptyScene()), resourceIds: parseJson(row.resource_ids_json, []),
    content: parseJson(row.content_json, emptyContent()), createdBy: row.created_by, reviewReason: row.review_reason,
    createdAt: row.created_at, updatedAt: row.updated_at };
}

export function mapTask(row: any): Task {
  return { id: row.id, schoolId: row.school_id, adaptationId: row.adaptation_id, status: row.status,
    currentStep: row.current_step, totalSteps: row.total_steps, stepName: row.step_name, progress: row.progress,
    cancelRequested: row.cancel_requested, error: row.error, heartbeatAt: row.heartbeat_at,
    createdAt: row.created_at, updatedAt: row.updated_at };
}
