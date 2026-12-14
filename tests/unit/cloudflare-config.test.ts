import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const valid = `{
  "main": "src/server/cloudflare/worker.ts",
  "d1_databases": [{"binding":"DB", "database_name":"reader-rebuild", "database_id":"cc24cd13-b4d5-4ebf-b793-44b067aa423b", "migrations_dir":"cloudflare/migrations"}],
  "vars": {"APP_ORIGIN":"https://read.yuxingyizhou.top"},
  "assets": {"directory":"out", "run_worker_first":["/api/*"]},
  "durable_objects": {"bindings":[{"name":"AUTH_RUNTIME", "class_name":"AuthRuntime"}, {"name":"READING_COORDINATOR", "class_name":"ReadingCoordinator"}]},
  "migrations": [{"tag":"v1", "new_sqlite_classes":["AuthRuntime", "ReadingCoordinator"]}]
}`;

function verify(text: string) {
  mkdirSync(resolve('artifacts'), {recursive:true});
  const dir = mkdtempSync(resolve('artifacts/config-regression-'));
  const path = join(dir, 'wrangler.jsonc');
  try {
    writeFileSync(path, text);
    return spawnSync(process.execPath, [resolve('scripts/cloudflare/verify-cloudflare-config.mjs'), '--remote'], {
      cwd: dir, encoding: 'utf8',
    });
  } finally {
    unlinkSync(path);
    rmdirSync(dir);
  }
}

describe('Cloudflare configuration CLI', () => {
  it('accepts configuration comments without corrupting HTTPS origins', () => {
    const result = verify(valid.replace('{', '{\n // wrangler.jsonc\n /* deployment configuration */'));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('accepts trailing commas in Wrangler JSONC', () => {
    const result = verify(valid.replace(/\n}$/, ',\n}'));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('rejects incomplete JSONC with the configuration filename and line number', () => {
    const result = verify('{\n // wrangler.jsonc\n "name":\n}');
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/wrangler\.jsonc:\d+:\d+/);
  });

  it('still rejects a placeholder database ID after parsing comments', () => {
    const result = verify('// config\n' + valid.replace('cc24cd13-b4d5-4ebf-b793-44b067aa423b', '00000000-0000-0000-0000-000000000000'));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Replace the placeholder database_id');
  });
});
