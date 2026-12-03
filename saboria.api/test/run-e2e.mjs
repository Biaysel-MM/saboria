/**
 * Pruebas de punta a punta contra una base de datos de PRUEBA.
 *
 *   npm run test:e2e
 *
 * 1. Toma DATABASE_URL de .env y usa la misma base con sufijo `_test`
 *    (se niega a seguir si el nombre no termina en `_test`: tus datos reales
 *    nunca se tocan).
 * 2. Borra y vuelve a crear esa base, aplica las migraciones y el seed.
 * 3. Compila y levanta la API en el puerto 3099 apuntando a esa base.
 * 4. Corre test/e2e/*.test.mjs y apaga la API.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createConnection } from 'mariadb';

const PORT = process.env.E2E_PORT || '3099';
const API = `http://localhost:${PORT}/api`;

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const real = new URL(env.DATABASE_URL);
const testDb = `${real.pathname.replace(/^\//, '')}_test`;
if (!/_test$/.test(testDb)) throw new Error('La base de prueba debe terminar en _test');
const testUrl = new URL(real);
testUrl.pathname = `/${testDb}`;

const childEnv = {
  ...process.env,
  DATABASE_URL: testUrl.toString(),
  PORT,
  NODE_ENV: 'test',
  // sin SMTP: el registro devuelve el código (devCode) para verificar la cuenta
  SMTP_HOST: '',
};

function run(cmd, args) {
  console.log(`\n› ${cmd} ${args.join(' ')}`);
  // un solo texto de comando: en Windows npx necesita shell
  const r = spawnSync(`${cmd} ${args.join(' ')}`, { stdio: 'inherit', env: childEnv, shell: true });
  if (r.status !== 0) throw new Error(`Falló: ${cmd} ${args.join(' ')}`);
}

async function resetDatabase() {
  console.log(`› Recreando la base de prueba "${testDb}"`);
  const conn = await createConnection({
    host: real.hostname,
    port: Number(real.port || 3306),
    user: decodeURIComponent(real.username || 'root'),
    password: decodeURIComponent(real.password || ''),
  });
  await conn.query(`DROP DATABASE IF EXISTS \`${testDb}\``);
  await conn.query(`CREATE DATABASE \`${testDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.end();
}

async function waitForApi(ms = 30000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${API}/settings`);
      if (r.ok) return;
    } catch {
      /* todavía arrancando */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('La API de prueba no arrancó a tiempo');
}

let server;
let code = 1;
try {
  await resetDatabase();
  run('npx', ['prisma', 'migrate', 'deploy']);
  run('npx', ['tsx', 'src/seed.ts']);
  if (!process.argv.includes('--no-build')) run('npx', ['nest', 'build']);

  console.log(`\n› Levantando la API de prueba en ${API}`);
  server = spawn('node', ['dist/main'], { env: childEnv, stdio: ['ignore', 'ignore', 'inherit'] });
  await waitForApi();

  const r = spawnSync('node --test --test-concurrency=1 "test/e2e/*.test.mjs"', {
    stdio: 'inherit',
    env: { ...process.env, E2E_API: API },
    shell: true,
  });
  code = r.status ?? 1;
} catch (e) {
  console.error(`\n✖ ${e.message}`);
} finally {
  server?.kill();
}
process.exit(code);
