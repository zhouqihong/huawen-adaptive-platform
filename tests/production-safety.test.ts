import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const databases: string[] = [];
afterEach(() => {
  for (const database of databases.splice(0)) {
    for (const suffix of ['', '-wal', '-shm']) rmSync(`${database}${suffix}`, { force: true });
  }
});

describe('生产环境默认配置', () => {
  it('即使误设 SEED_DEMO=true，也不会创建演示账户或开放演示模式', () => {
    const database = path.resolve(`data/test-production-${randomUUID()}.db`);
    databases.push(database);
    const script = `
      const { db, demoModeEnabled } = await import('./src/server/db.ts');
      console.log(JSON.stringify({ users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
        demoMode: demoModeEnabled(), userVersion: db.pragma('user_version', { simple: true }) }));
      db.close();
    `;
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
      cwd: process.cwd(), env: { ...process.env, NODE_ENV: 'production', SEED_DEMO: 'true', DB_PATH: database }, encoding: 'utf8',
    });
    expect(result.status, result.stderr).toBe(0);
    const output = JSON.parse(result.stdout.trim());
    expect(output).toEqual({ users: 0, demoMode: false, userVersion: 2 });
  });
});
