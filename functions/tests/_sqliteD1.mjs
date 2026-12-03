// A minimal D1 stand-in backed by a real SQLite file through the sqlite3 CLI, so handler tests
// run the SQL the app actually sends (joins, constraints, transactions) instead of matching
// query strings. Parameters are inlined as SQL literals; good enough for tests, not for prod.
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
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

// Replaces each `?` outside string literals with the next bound value.
function inline(sql, args) {
  let out = '';
  let index = 0;
  let inString = false;
  for (const char of sql) {
    if (char === "'") inString = !inString;
    if (char === '?' && !inString) {
      if (index >= args.length) throw new Error(`Missing bind value ${index + 1} for: ${sql}`);
      out += literal(args[index++]);
    } else {
      out += char;
    }
  }
  if (index !== args.length) throw new Error(`Expected ${index} bind values, got ${args.length}: ${sql}`);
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

  toSql() {
    return inline(this.sql, this.args).trim().replace(/;$/, '');
  }

  async first() {
    return (await this.all()).results[0] ?? null;
  }

  async all() {
    return { results: this.db.query(`${this.toSql()};`) };
  }

  async run() {
    const [row] = this.db.query(`${this.toSql()};\nSELECT changes() AS changes;`);
    return { success: true, meta: { changes: row?.changes ?? 0 } };
  }
}

export class SqliteD1 {
  constructor() {
    this.file = join(mkdtempSync(join(tmpdir(), 'wwm-d1-')), 'd1.sqlite');
    const schema = readFileSync(fileURLToPath(new URL('../../db/schema_d1.sql', import.meta.url)), 'utf8');
    this.exec(schema);
  }

  prepare(sql) {
    return new Statement(this, sql);
  }

  // D1 batches are one transaction: any failure rolls back every statement.
  async batch(statements) {
    const body = statements.map((statement) => `${statement.toSql()};`).join('\n');
    this.exec(`BEGIN;\n${body}\nCOMMIT;`);
    return statements.map(() => ({ success: true }));
  }

  exec(sql) {
    this.query(sql);
  }

  /** Runs SQL and returns the rows of the last result set. */
  query(sql) {
    let output;
    try {
      // -bail stops at the first error; the open transaction is then discarded with the process.
      output = execFileSync('sqlite3', ['-bail', '-json', this.file], {
        input: `PRAGMA foreign_keys = ON;\n${sql}`,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      throw new Error(String(err.stderr || err.message).trim());
    }
    const sets = output.trim().split(/\n(?=\[)/).filter(Boolean);
    return sets.length ? JSON.parse(sets[sets.length - 1]) : [];
  }
}
