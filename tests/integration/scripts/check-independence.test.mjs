import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

function fixture(t, contents) {
  const cwd = mkdtempSync(join(tmpdir(), 'independence-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd });
  writeFileSync(join(cwd, 'example.txt'), contents);
  execFileSync('git', ['add', 'example.txt'], { cwd });
  return (pattern = '') => spawnSync(process.execPath, [join(import.meta.dirname, 'check-independence.mjs')], {
    env: { ...process.env, ECO_ROOT: cwd, ECO_PRIVATE_NAMES: pattern },
    encoding: 'utf8',
  });
}

test('distinguishes no matches from a failed search', (t) => {
  const scan = fixture(t, 'https://example.com');
  assert.equal(scan().status, 0);
  const failed = scan('[private-pattern');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /git grep failed/);
  assert.doesNotMatch(failed.stderr, /private-pattern/);
});

test('reports locations without publishing matches', (t) => {
  const key = 'phc_' + 'a'.repeat(32);
  const scan = fixture(t, `${key}\nhttps://internal-brand.xyz\nPrivateBrand`);
  const result = scan('privatebrand');
  assert.equal(result.status, 1);
  for (const line of [1, 2, 3]) assert.ok(result.stderr.includes(`"example.txt":${line}`));
  assert.doesNotMatch(result.stdout + result.stderr, /phc_|internal-brand|privatebrand/i);
});
