import { db, parseJson } from './db.js';
import type { SearchResult } from '../shared/types.js';

type UnitRow = {
  unit_id: string; resource_id: string; title: string; heading: string; content: string;
  keywords_json: string; source_name: string; source_version: string;
};
type CachedUnit = UnitRow & { tokenSet: Set<string>; vector: number[]; normalizedContent: string; cleanContent: string };
const corpusCache = new Map<string, { signature: string; units: CachedUnit[] }>();

export function tokenize(input: string): string[] {
  const normalized = input.toLowerCase().replace(/[^\p{Letter}\p{Number}]+/gu, ' ');
  const ascii = normalized.match(/[a-z0-9_]{2,}/g) || [];
  const chineseRuns = normalized.match(/[\u4e00-\u9fff]+/g) || [];
  const chinese: string[] = [];
  chineseRuns.forEach((run) => {
    for (let index = 0; index < run.length - 1; index += 1) chinese.push(run.slice(index, index + 2));
    if (run.length === 1) chinese.push(run);
  });
  return [...new Set([...ascii, ...chinese])];
}

function hashedVector(tokens: string[], dimensions = 128) {
  const vector = Array<number>(dimensions).fill(0);
  tokens.forEach((token) => {
    let hash = 2166136261;
    for (const character of token) {
      hash ^= character.codePointAt(0) || 0;
      hash = Math.imul(hash, 16777619);
    }
    vector[Math.abs(hash) % dimensions] += 1;
  });
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => value / norm);
}

function cosine(left: number[], right: number[]) {
  return left.reduce((sum, value, index) => sum + value * (right[index] || 0), 0);
}

function rankMap(ids: string[]) { return new Map(ids.map((unitId, index) => [unitId, index + 1])); }

function authorizedCorpus(schoolId: string) {
  const marker = db.prepare(`SELECT COUNT(*) AS resourceCount,COALESCE(MAX(updated_at),'') AS latest FROM resources
    WHERE school_id=? AND rights_status='authorized' AND review_status='approved'`).get(schoolId) as { resourceCount: number; latest: string };
  const signature = `${marker.resourceCount}:${marker.latest}`;
  const cached = corpusCache.get(schoolId);
  if (cached?.signature === signature) return cached.units;
  const rows = db.prepare(`SELECT u.id AS unit_id,u.resource_id,u.heading,u.content,u.keywords_json,
      r.title,r.source_name,r.source_version FROM resource_units u JOIN resources r ON r.id=u.resource_id
    WHERE r.school_id=? AND r.rights_status='authorized' AND r.review_status='approved'`).all(schoolId) as UnitRow[];
  const units = rows.map((row): CachedUnit => {
    const tokens = tokenize(`${row.heading} ${row.content} ${parseJson<string[]>(row.keywords_json, []).join(' ')}`);
    return { ...row, tokenSet: new Set(tokens), vector: hashedVector(tokens),
      normalizedContent: row.content.toLowerCase(), cleanContent: row.content.replace(/\s+/g, ' ').trim() };
  });
  if (corpusCache.size >= 32) corpusCache.delete(corpusCache.keys().next().value!);
  corpusCache.set(schoolId, { signature, units });
  return units;
}

export function hybridSearch(schoolId: string, query: string, limit = 10): SearchResult[] {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 10, 1), 30);
  const rows = authorizedCorpus(schoolId);
  const queryTokens = tokenize(query.trim());
  if (!queryTokens.length || !rows.length) return [];
  const queryVector = hashedVector(queryTokens);
  const keywordScores = new Map<string, number>();
  const vectorScores = new Map<string, number>();
  rows.forEach((row) => {
    const hits = queryTokens.filter((token) => row.tokenSet.has(token)).length;
    const phraseBoost = query.trim().length > 1 && row.normalizedContent.includes(query.trim().toLowerCase()) ? 2 : 0;
    keywordScores.set(row.unit_id, hits / queryTokens.length + phraseBoost);
    vectorScores.set(row.unit_id, cosine(queryVector, row.vector));
  });
  const keywordRanking = [...rows].sort((a, b) => (keywordScores.get(b.unit_id)! - keywordScores.get(a.unit_id)!)).map((row) => row.unit_id);
  const vectorRanking = [...rows].sort((a, b) => (vectorScores.get(b.unit_id)! - vectorScores.get(a.unit_id)!)).map((row) => row.unit_id);
  const keywordRanks = rankMap(keywordRanking);
  const vectorRanks = rankMap(vectorRanking);
  return rows.filter((row) => (keywordScores.get(row.unit_id) || 0) > 0 || (vectorScores.get(row.unit_id) || 0) > 0.08)
    .map((row) => {
      const keywordRank = keywordRanks.get(row.unit_id)!;
      const vectorRank = vectorRanks.get(row.unit_id)!;
      return {
        resourceId: row.resource_id, unitId: row.unit_id, title: row.title, heading: row.heading,
        snippet: row.cleanContent.slice(0, 240), sourceName: row.source_name, sourceVersion: row.source_version,
        keywordRank, vectorRank, rrfScore: 1 / (60 + keywordRank) + 1 / (60 + vectorRank),
      };
    })
    .sort((a, b) => b.rrfScore - a.rrfScore)
    .slice(0, safeLimit);
}
