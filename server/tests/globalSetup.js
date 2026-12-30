import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Rebuilds the test database from ALL real migration SQL files (in order) before every run.
// That also verifies the migration itself is valid (including `CREATE EXTENSION vector`).
// applyMigrations(client) applies all; (client, 0, 1) applies only the first; (client, 1, 2) only the second.
export async function applyMigrations(client, from = 0, to = Infinity) {
  const dir = path.join(__dirname, '../prisma/migrations');
  const folders = fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  for (const folder of folders.slice(from, to)) {
    await client.query(fs.readFileSync(path.join(dir, folder, 'migration.sql'), 'utf8'));
  }
}

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/prepall_test';
  const dbName = new URL(url).pathname.slice(1);
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to reset "${dbName}". Test database names must end in "_test".`);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await applyMigrations(client);
  await client.end();
}
