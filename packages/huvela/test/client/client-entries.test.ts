/**
 * The client registration list (`app/client-entries.ts`) names every client entry point,
 * so a module that declares a Home card (or, later, a Person Record tab) is
 * collected. Read as text: importing it would load every client entry.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const app = (path: string) => fileURLToPath(new URL(`../../app/${path}`, import.meta.url));
const folders = (dir: string) => readdirSync(app(dir), { withFileTypes: true }).filter(entry => entry.isDirectory() && existsSync(app(`${dir}/${entry.name}/index.ts`))).map(entry => entry.name);

/**
 * Client modules that are not contributors: the conventions, the frame that reads the list, and
 * the visual primitives (a component library pages import, with nothing to collect).
 */
const NOT_LISTED = ['screens', 'nav', 'visual'];

describe('the client registration list', () => {
  const list = readFileSync(app('client-entries.ts'), 'utf8');

  it('imports every client entry point once', () => {
    for (const module of folders('kernel').filter(name => !NOT_LISTED.includes(name))) {
      expect(list.match(new RegExp(`from '\\./kernel/${module}';`, 'g')), `kernel/${module}`).toHaveLength(1);
    }
    for (const area of folders('areas')) expect(list.match(new RegExp(`from '\\./areas/${area}';`, 'g')), `areas/${area}`).toHaveLength(1);
  });

  it('leaves out the conventions and the frame that reads it', () => {
    for (const module of NOT_LISTED) expect(list).not.toContain(`'./kernel/${module}'`);
  });
});
