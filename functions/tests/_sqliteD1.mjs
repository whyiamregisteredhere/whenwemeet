// A small D1 stand-in backed by a real SQLite file (the sqlite3 CLI) and db/schema_d1.sql, so
// tests can run the real Pages Functions handlers against the real schema and SQL. Slow per
// query (one process each), fine for contract tests. Parameters are inlined as SQL literals.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function hasSqlite() {
  try {
    execFileSync('sqlite3', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function literal(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Cannot bind ${value}`);
    return String(value);
  }
  return `'${String(value).replace(/'/g, "''")}'`;
}

function inline(sql, args) {
  let index = 0;
  const out = sql.replace(/\?/g, () => {
    if (index >= args.length) throw new Error(`Missing bind value ${index + 1} for: ${sql}`);
    return literal(args[index++]);
  });
  if (index !== args.length) throw new Error(`Bound ${args.length} values, SQL uses ${index}: ${sql}`);
  return out;
}

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.args = [];
  }

  bind(...args) {
    this.args = args;
    return this;
  }

  async all() {
    return { results: this.db.query(inline(this.sql, this.args)), success: true };
  }

  async first() {
    return this.db.query(inline(this.sql, this.args))[0] ?? null;
  }

  async run() {
    const rows = this.db.query(`${inline(this.sql, this.args)};\nSELECT changes() AS __changes;`);
    const changes = rows.find((row) => '__changes' in row)?.__changes ?? 0;
    return { success: true, meta: { changes } };
  }
}

export class SqliteD1 {
  constructor() {
    this.file = join(mkdtempSync(join(tmpdir(), 'wwm-d1-')), 'test.sqlite');
    const schema = readFileSync(fileURLToPath(new URL('../../db/schema_d1.sql', import.meta.url)), 'utf8');
    execFileSync('sqlite3', [this.file], { input: schema });
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  async batch(statements) {
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  }

  query(sql) {
    const out = execFileSync('sqlite3', ['-json', '-bail', this.file], {
      input: `PRAGMA foreign_keys = ON;\n${sql};\n`,
      encoding: 'utf8',
    }).trim();
    if (!out) return [];
    // One JSON array per statement that returned rows.
    return JSON.parse(`[${out.replace(/\]\s*\[/g, '],[')}]`).flat();
  }
}
