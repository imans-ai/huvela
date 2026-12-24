/**
 * The CI check for the screens API: every route file under `server/api/huvela/ui/` is made
 * with the route wrapper, and every Permission a route names is declared in the Manifest (and so
 * in the suggested `owner` Role, `test/manifest.test.ts`).
 */
import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../huvela.app';
import { defineEventHandler } from 'h3';
import { ANY_SESSION, describeHuvelaRoute } from '../../server/kernel/http';

const API_DIR = fileURLToPath(new URL('../../server/api/huvela/ui/', import.meta.url));
const routeFiles = readdirSync(API_DIR, { recursive: true, encoding: 'utf8' })
  .filter(file => /\.[cm]?ts$/.test(file) && !/\.d\.ts$/.test(file))
  .sort();
const declared = new Set<string>(huvelaApp.permissions.map(permission => permission.code));

describe('route files under the screens API', () => {
  it('exist (the health route at least)', () => {
    expect(routeFiles).toContain('health.get.ts');
  });

  it('are told apart from a handler made without the wrapper', () => {
    expect(describeHuvelaRoute(defineEventHandler(() => 'raw'))).toBeNull();
  });

  it.each(routeFiles)('%s uses the route wrapper with a declared Permission', async (file) => {
    const module = await import(pathToFileURL(`${API_DIR}${file}`).href) as { default?: unknown };
    const route = describeHuvelaRoute(module.default);
    expect(route, `${file} must default-export defineHuvelaRoute({ permission, input, operation })`).not.toBeNull();
    if (route!.permission !== ANY_SESSION) {
      expect(declared, `${file} names ${route!.permission}, which no Manifest fragment declares`).toContain(route!.permission);
    }
  });
});
