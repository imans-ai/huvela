import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The pack-release check of CI (`scripts/check-pack-release.mjs`), run as CI runs it: over a range
 * of a git repository, here a scratch one with the repository's pack layout.
 */
const script = fileURLToPath(new URL('../../../../scripts/check-pack-release.mjs', import.meta.url));
const PACKS = 'packages/huvela/server/packs';

let repo: string;

function git(...args: string[]) {
  const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

function write(path: string, content: string) {
  const file = join(repo, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function packFile(pack: string, release: string) {
  write(`${PACKS}/${pack}/pack.ts`, `export const ${pack} = defineCountryPack({\n  code: '${pack}',\n  release: '${release}',\n});\n`);
}

function commit(message: string) {
  git('add', '-A');
  git('commit', '-q', '-m', message);
  return git('rev-parse', 'HEAD');
}

function check(base: string, head: string, ...flags: string[]) {
  const result = spawnSync(process.execPath, [script, base, head, ...flags], { cwd: repo, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'huvela-pack-release-'));
  git('init', '-q');
  packFile('br', '2026.11.7');
  packFile('generic', '2026.11.5');
  write(`${PACKS}/br/rules/index.ts`, 'export const rule = 1;\n');
  write('packages/huvela/server/kernel/time/index.ts', 'export const time = 1;\n');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('the pack-release check', () => {
  it('fails a range that changes a file of br without raising its release', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    const head = commit('change br');

    const result = check(base, head);

    expect(result.status).toBe(1);
    expect(result.output).toContain('pack br');
    expect(result.output).toContain('2026.11.7');
  });

  it('passes a range that changes br and raises its release', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    commit('change br');
    packFile('br', '2026.11.8');
    const head = commit('raise br');

    expect(check(base, head).status).toBe(0);
  });

  it('passes a range that touches no pack', () => {
    const base = commit('base');
    write('packages/huvela/server/kernel/time/index.ts', 'export const time = 2;\n');
    const head = commit('change the kernel');

    expect(check(base, head).status).toBe(0);
  });

  it('fails a lower release and a malformed one', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    packFile('br', '2026.9.12');
    const lower = commit('lower br');

    expect(check(base, lower).status).toBe(1);
    expect(check(base, lower).output).toContain('not greater than 2026.11.7');

    packFile('br', '2026-11-8');
    const malformed = commit('malformed br');

    expect(check(base, malformed).status).toBe(1);
    expect(check(base, malformed).output).toContain('YYYY.M.N');
  });

  it('compares the parts as numbers: 2026.11.10 follows 2026.11.9, and a new month or year resets the count', () => {
    packFile('br', '2026.11.9');
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    packFile('br', '2026.11.10');
    const next = commit('raise br');

    expect(check(base, next).status).toBe(0);

    packFile('br', '2027.1.1');
    expect(check(base, commit('a new year')).status).toBe(0);
  });

  it('checks each changed pack on its own', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    packFile('br', '2026.11.8');
    write(`${PACKS}/generic/rules/index.ts`, 'export const rule = 1;\n');
    const head = commit('change both, raise br');

    const result = check(base, head);

    expect(result.status).toBe(1);
    expect(result.output).toContain('pack generic');
    expect(result.output).not.toContain('pack br');
  });

  it('does not count a test file beside the pack code as a change', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/domain/precedence.test.ts`, 'it(\'holds\', () => {});\n');
    const head = commit('add a golden case');

    expect(check(base, head).status).toBe(0);
  });

  it('accepts a new pack at any well-formed release', () => {
    const base = commit('base');
    packFile('pt', '2026.11.1');
    const head = commit('add pt');

    expect(check(base, head).status).toBe(0);
  });

  it('only warns on a pull request, where branches never edit the release', () => {
    const base = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    const head = commit('change br');

    const result = check(base, head, '--warn');

    expect(result.status).toBe(0);
    expect(result.output).toContain('::warning');
    expect(result.output).toContain('pack br');
  });

  it('compares a branch from where it left main, so later raises on main do not count against it', () => {
    const fork = commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    packFile('br', '2026.11.8');
    const main = commit('another landing raises br');
    git('checkout', '-q', '-b', 'topic', fork);
    write('packages/huvela/server/kernel/time/index.ts', 'export const time = 2;\n');
    const topic = commit('change the kernel');

    expect(check(main, topic).status).toBe(0);
  });

  it('compares a new branch against the first parent of its head', () => {
    commit('base');
    write(`${PACKS}/br/rules/index.ts`, 'export const rule = 2;\n');
    const head = commit('change br');

    expect(check('0000000000000000000000000000000000000000', head).status).toBe(1);
  });
});
