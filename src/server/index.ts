import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const [{ app }, { assertProductionSafety, db }] = await Promise.all([import('./app.js'), import('./db.js')]);
assertProductionSafety();

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';
const server = app.listen(port, host, () => {
  console.log(`华文智配服务已启动：http://${host}:${port}`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
