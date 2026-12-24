/**
 * Every people and organisation route has a page on the App Shell page
 * contract: `layout: 'shell'`, a breadcrumb, the route's Permission (declared in the Manifest) and
 * `ImansPage` as the first element. Read as text: a page needs Nuxt to render. A page that
 * replaces a route's file keeps this contract.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../huvela.app';

/** Route, page file under `app/pages/huvela/`, Permission, drill-down section (if any). */
const PAGES: readonly (readonly [string, string, string, string | null])[] = [
  ['/huvela/me/record', 'me/record.vue', 'huvela.self.use', null],
  ['/huvela/me/privacy', 'me/privacy.vue', 'huvela.self.use', null],
  ['/huvela/team', 'team/index.vue', 'huvela.team.use', 'team'],
  ['/huvela/team/[relationshipId]', 'team/[relationshipId].vue', 'huvela.team.use', null],
  ['/huvela/team/requests', 'team/requests.vue', 'huvela.movements.request', null],
  ['/huvela/directory', 'directory/index.vue', 'huvela.directory.view', null],
  ['/huvela/directory/[personId]', 'directory/[personId].vue', 'huvela.directory.view', null],
  ['/huvela/directory/org-chart', 'directory/org-chart.vue', 'huvela.directory.view', null],
  ['/huvela/people', 'people/index.vue', 'huvela.people.view', 'people'],
  ['/huvela/people/[id]', 'people/[id].vue', 'huvela.people.view', 'people'],
  ['/huvela/people/new', 'people/new.vue', 'huvela.people.manage', 'people'],
  ['/huvela/people/movements', 'people/movements/index.vue', 'huvela.movements.manage', 'people'],
  ['/huvela/people/movements/[id]', 'people/movements/[id].vue', 'huvela.movements.manage', 'people'],
  ['/huvela/people/batches', 'people/batches.vue', 'huvela.movements.manage', 'people'],
  ['/huvela/people/reorganizations', 'people/reorganizations.vue', 'huvela.org.manage', 'people'],
  ['/huvela/people/change-requests', 'people/change-requests.vue', 'huvela.people.manage', 'people'],
  ['/huvela/people/external-parties', 'people/external-parties.vue', 'huvela.people.manage', 'people'],
  ['/huvela/people/imports', 'people/imports/index.vue', 'huvela.import.prepare', 'people'],
  ['/huvela/people/imports/[runId]', 'people/imports/[runId].vue', 'huvela.import.prepare', 'people'],
  ['/huvela/org/units', 'org/units.vue', 'huvela.org.view', 'people'],
  ['/huvela/org/jobs', 'org/jobs.vue', 'huvela.org.view', 'people'],
  ['/huvela/org/cost-centres', 'org/cost-centres.vue', 'huvela.org.view', 'people'],
  ['/huvela/org/positions', 'org/positions.vue', 'huvela.org.view', 'people'],
  ['/huvela/settings/people', 'settings/people.vue', 'huvela.people.configure', 'settings'],
];

const page = (file: string) => fileURLToPath(new URL(`../../app/pages/huvela/${file}`, import.meta.url));
const declared = new Set<string>(huvelaApp.permissions.map(permission => permission.code));
/** The keys of every locale file of one locale, as dotted paths. */
const copy = (locale: string) => {
  const keys = new Set<string>();
  const dir = fileURLToPath(new URL(`../../i18n/locales/${locale}/`, import.meta.url));
  const walk = (node: unknown, prefix: string): void => {
    if (node && typeof node === 'object') for (const [key, value] of Object.entries(node)) walk(value, prefix ? `${prefix}.${key}` : key);
    else keys.add(prefix);
  };
  // Every locale file of the locale: a page keeps its copy in its own file.
  for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) walk(JSON.parse(readFileSync(`${dir}${file}`, 'utf8')), '');
  return keys;
};

describe('the people and organisation pages', () => {
  it.each(PAGES)('%s is a shell page with its Permission and breadcrumb', (_route, file, permission, section) => {
    expect(existsSync(page(file)), file).toBe(true);
    const source = readFileSync(page(file), 'utf8');
    expect(source).toContain('layout: \'shell\'');
    expect(source).toContain(`permission: '${permission}'`);
    expect(source).toMatch(/breadcrumb: \[\{ labelKey: '/);
    expect(source).toMatch(/<template>\s*<ImansPage\b/);
    if (section) expect(source).toContain(`section: '${section}'`);
    else expect(source).not.toMatch(/section: '/);
    expect(declared, permission).toContain(permission);
  });

  it.each(['en', 'es', 'pt-br'])('has copy in %s for every breadcrumb and placeholder', (locale) => {
    const keys = copy(locale);
    for (const [, file] of PAGES) {
      const source = readFileSync(page(file), 'utf8');
      for (const [, key] of source.matchAll(/(?:labelKey: |t\()'(huvela\.[\w.]+)'/g)) expect(keys, `${file}: ${key}`).toContain(key);
    }
  });
});
