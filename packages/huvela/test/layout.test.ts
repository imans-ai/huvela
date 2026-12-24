import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fragments } from '../manifest';
import { compose, moduleDefaults, moduleNames, privacyDeclarations } from '../server/composition';
import { demoSeeds } from '../server/demo/seeds';

/**
 * Every module, in boot order. A module has a server entry point; its other parts (`schema`,
 * `privacy`, `demo`, `defaults`, its composition registration, its Manifest fragment and its client
 * entry point) exist only when they hold something, and a part that exists is named by the list that
 * reads it. These tests compare the files with the lists, so a forgotten line fails here instead of
 * silently leaving a part out.
 */
const KERNEL = [
  'ids', 'time', 'quantities', 'errors', 'numbering', 'http', 'people-port', 'outbox', 'scheduler', 'audit',
  'structure', 'country', 'rules', 'timeline', 'periods', 'calendar', 'approvals', 'tasks', 'inbox', 'access',
  'audience', 'disclosure', 'questionnaire', 'devices', 'custom-fields', 'catalog', 'documents', 'notifications',
  'privacy', 'import', 'agenda', 'action-plans', 'analytics',
];
const AREAS = [
  'governance', 'org', 'people',
  'time-off', 'timeclock', 'worktime', 'pay', 'benefits', 'payroll', 'obligations', 'compensation', 'competencies',
  'goals', 'performance', 'learning', 'career', 'succession', 'recruiting', 'journeys', 'assets',
  'safety', 'occupational-health', 'issuance', 'wellbeing', 'services', 'climate', 'recognition', 'assessments',
  'intranet', 'insights',
];
const MODULES = [...KERNEL, ...AREAS];
/**
 * Client-only kernel modules: a client entry point and nothing on the server, in the composition
 * root or in the Manifest. `screens` holds the client conventions; `visual` the visual primitives
 * and the only imports of their libraries (ADR 1000).
 */
const CLIENT_ONLY = ['screens', 'visual'];

/** The operation groups of the areas that are split into groups, in the order every list keeps. */
const GROUPS: Record<string, readonly string[]> = {
  'org': ['structure', 'positions', 'import-sheets'],
  'people': [
    'identity/persons', 'identity/personal-data', 'identity/dependants', 'identity/protected', 'identity/lifecycle',
    'relationships/core', 'relationships/placement', 'relationships/chains', 'relationships/external', 'relationships/positions',
    'movements/engine', 'movements/history', 'movements/batches', 'movements/reorganizations',
    'management', 'directory', 'requirements/documents', 'requirements/completeness', 'import-sheets', 'spine',
  ],
  'time-off': ['types', 'absences', 'entitlements', 'requests', 'programming', 'leaves', 'formalities'],
  'timeclock': ['recorders', 'journal', 'files', 'capture'],
  'worktime': ['arrangements', 'rosters', 'treatment', 'results', 'bank', 'closing', 'handoff', 'registration'],
  'pay': ['base', 'elements', 'recurring', 'authorisations', 'accounts', 'tax', 'employer', 'adjustments'],
  'payroll': ['engagements', 'runs', 'inputs', 'findings', 'handoff', 'results', 'statements', 'late-inputs'],
  'obligations': ['register', 'definitions', 'filings', 'responses'],
  'compensation': ['structures', 'reviews', 'variable', 'rewards', 'equity', 'cost'],
  'assets': ['equipment', 'work-access'],
  'benefits': ['plans', 'eligibility', 'enrolments', 'transport', 'entitlements', 'providers', 'continuation'],
  'goals': ['cycles', 'plans', 'updates', 'indicators', 'alignment', 'closing', 'rituals', 'programme'],
  'performance': ['templates', 'cycles', 'reviews', 'calibration', 'feedback', 'meetings', 'development'],
  'learning': ['catalogue', 'delivery', 'records', 'certifications', 'compliance', 'paths', 'effectiveness', 'mentoring'],
  'recruiting': [
    'configuration', 'requisitions', 'openings', 'intake', 'messages', 'talent', 'candidacies', 'evaluation', 'offers', 'insights',
  ],
  'journeys': ['engine', 'hiring', 'onboarding', 'offboarding', 'moves', 'alumni'],
  'safety': [
    'exposure', 'requirements', 'authorizations', 'equipment', 'occurrences', 'actions', 'committee', 'programmes', 'psychosocial',
  ],
  'occupational-health': ['exams', 'fitness', 'adaptation', 'quota', 'custody'],
  'career': ['profile', 'possibilities', 'opportunities', 'eligibility', 'promotions', 'conversations'],
  'succession': ['plans', 'nominations', 'pools', 'judgements', 'reviews'],
  'services': ['offer', 'requests', 'desk', 'knowledge', 'appointments'],
  'climate': ['surveys', 'rounds', 'journeys', 'results', 'comments', 'plans'],
  'intranet': ['spaces', 'publications', 'announcements', 'feed', 'events', 'library', 'interactions', 'moderation', 'screens'],
  'insights': ['boards', 'explorer', 'deliveries', 'alerts', 'workforce', 'figures', 'plans', 'catalogue'],
};
/**
 * The module sub-folders of both Country Packs, each with its `index.ts`: one file per pack port of
 * the module. `agenda` has a Brazil part only; `competencies`, `assets`, `goals`,
 * `performance`, `issuance`, `wellbeing`, `succession`, `services`, `climate`, `recognition` and
 * `insights` have no pack port (the pack owns no analytics code).
 */
const PACK_SUBFOLDERS = [
  'br/climate', 'br/performance',
  'br/people', 'br/org', 'generic/people', 'generic/org',
  'br/agenda', 'br/time-off', 'br/timeclock', 'br/worktime', 'br/pay', 'br/payroll', 'br/obligations', 'br/compensation',
  'generic/time-off', 'generic/timeclock', 'generic/worktime', 'generic/pay', 'generic/payroll', 'generic/obligations',
  'generic/compensation',
  'br/benefits', 'br/learning', 'br/recruiting', 'br/journeys', 'br/safety', 'br/occupational-health',
  'generic/benefits', 'generic/learning', 'generic/recruiting', 'generic/journeys', 'generic/safety', 'generic/occupational-health',
  'br/career', 'br/assessments', 'br/intranet', 'generic/career', 'generic/assessments', 'generic/intranet',
  'br/recognition',
];
/** Pack folders of kernel modules and `governance`, which fill them themselves. */
const FOUNDATION_PACK_FOLDERS = ['agreements', 'calendar', 'catalog', 'country', 'documents', 'governance', 'notifications', 'privacy', 'rules'];

const layer = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path: string) => (existsSync(layer(path)) ? readFileSync(layer(path), 'utf8') : '');
/** The relative specifiers a file re-exports (`export * from '<specifier>';`), in order. */
const reExports = (path: string) => [...read(path).matchAll(/^export \* from '([^']+)';$/gm)].map(match => match[1]);
/** The relative specifiers a file imports one binding from, in order. */
const imports = (path: string) => [...read(path).matchAll(/^import \{ \w+ as \w+ \} from '([^']+)';$/gm)].map(match => match[1]);
const folderOf = (module: string) => (AREAS.includes(module) ? 'areas' : 'kernel');
/** The modules that have the file `path(module)`, in boot order. */
const having = (path: (module: string) => string) => MODULES.filter(module => existsSync(layer(path(module))));
const folders = (path: string) => readdirSync(layer(path), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);

describe('the code layout', () => {
  it('has the modules of the list, each with a server entry point', () => {
    expect(folders('server/areas').sort()).toEqual([...AREAS].sort());
    for (const module of MODULES) expect(existsSync(layer(`server/${folderOf(module)}/${module}/index.ts`)), module).toBe(true);
  });

  it.each(CLIENT_ONLY)('keeps %s a client-only kernel module', (module) => {
    expect(existsSync(layer(`app/kernel/${module}/index.ts`))).toBe(true);
    for (const file of [`server/kernel/${module}`, `server/composition/${module}.ts`, `manifest/${module}.ts`]) {
      expect(existsSync(layer(file)), file).toBe(false);
    }
  });

  it('runs every registration from the composition root, in boot order', () => {
    expect(moduleNames).toEqual(having(module => `server/composition/${module}.ts`));
    expect(() => {
      compose();
      compose();
    }).not.toThrow();
  });

  it('reads every module\'s privacy declarations and reference defaults', () => {
    const root = read('server/composition/index.ts');
    for (const part of ['privacy', 'defaults']) {
      const listed = MODULES.filter(module => root.includes(`from '../${folderOf(module)}/${module}/${part}';`));
      expect(listed, part).toEqual(having(module => `server/${folderOf(module)}/${module}/${part}.ts`));
    }
    expect(privacyDeclarations.length).toBeGreaterThan(0);
    expect(moduleDefaults.some(entry => entry.defaults !== null)).toBe(true);
  });

  it('lists every module\'s demo seed', () => {
    expect(demoSeeds.map(entry => entry.module)).toEqual(having(module => `server/${folderOf(module)}/${module}/demo.ts`));
  });

  it('assembles the Manifest from every module\'s fragment', () => {
    // `settings` has a fragment and no module: the section's pages come from the module that owns each setting.
    expect(fragments.map(([name]) => name).filter(name => name !== 'settings')).toEqual(['navigation', ...having(module => `manifest/${module}.ts`)]);
  });

  it('re-exports every module\'s schema from the schema index', () => {
    const index = reExports('server/db/schema/index.ts');
    const path = (module: string) => `../../${folderOf(module)}/${module}/schema`;
    expect(index.filter(entry => MODULES.some(module => entry === path(module))))
      .toEqual(having(module => `server/${folderOf(module)}/${module}/schema.ts`).map(path));
  });

  it('has the module sub-folders of both Country Packs, and no other', () => {
    for (const folder of PACK_SUBFOLDERS) expect(existsSync(layer(`server/packs/${folder}/index.ts`)), folder).toBe(true);
    const present = ['br', 'generic'].flatMap(pack => readdirSync(layer(`server/packs/${pack}`), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !FOUNDATION_PACK_FOLDERS.includes(entry.name))
      .map(entry => `${pack}/${entry.name}`));
    expect(present.sort()).toEqual([...PACK_SUBFOLDERS].sort());
  });

  it('keeps nothing under the folders Nitro and Nuxt auto-import', () => {
    for (const folder of ['server/utils', 'app/composables', 'app/utils', 'shared/utils', 'shared/types']) {
      expect(existsSync(layer(folder)), folder).toBe(false);
    }
  });
});

const mergeRegistrations: Readonly<Partial<Record<string, string>>> = {
  'benefits': 'registerBenefitsMerge',
  'learning': 'registerLearningMerge',
  'safety': 'registerSafetyMerge',
  'occupational-health': 'registerOccupationalHealthMerge',
  'career': 'registerCareerMerge',
  'services': 'registerServicesMerge',
  'climate': 'registerClimateMerge',
  'intranet': 'registerIntranetMerge',
};

describe.each(Object.entries(GROUPS))('the operation groups of %s', (area, groups) => {
  const withPart = (path: (group: string) => string) => groups.filter(group => existsSync(layer(path(group))));

  it('lists operation groups, declared cross-group operations and merge registration in the server entry point', () => {
    expect(reExports(`server/areas/${area}/index.ts`)).toEqual(groups.map(group => `./${group}`));
    const crossGroup = area === 'benefits' ? ['export { specialistInput, specialistOperation } from \'./specialist\';'] : [];
    const merge = mergeRegistrations[area];
    if (merge) crossGroup.push(`export { ${merge} } from './registration';`);
    if (area === 'career') crossGroup.push('export { teamCareer } from \'./team\';');
    if (area === 'learning') crossGroup.push('export { learningWorklists } from \'./worklists\';');
    if (area === 'performance') crossGroup.push(
      'export { meetingDefaults, performanceSettings } from \'./settings\';',
      'export { performanceSettingsInput, savePerformanceSettings } from \'./settings-store\';');
    if (area === 'succession') crossGroup.push('export { successionSettings } from \'./settings\';');
    const entry = groups.map(group => `export * from './${group}';`);
    if (area === 'time-off') entry.splice(groups.indexOf('programming') + 1, 0,
      'export type { LotView } from \'./entitlements\';',
      'export type { LotView as ProgrammingLotView } from \'./programming\';');
    expect(read(`server/areas/${area}/index.ts`).replace(/\/\*\*[\s\S]*?\*\/\n/, '').trim().split('\n')).toEqual([
      ...entry, ...crossGroup,
    ]);
  });

  it('makes the client entry point one re-export line per group (and the frames of people)', () => {
    const frames = area === 'people' ? ['./frames'] : [];
    expect(reExports(`app/areas/${area}/index.ts`)).toEqual([...frames, ...withPart(group => `app/areas/${area}/${group}/index.ts`).map(group => `./${group}`)]);
  });

  it('lists every group\'s part in the schema, ports, privacy, defaults and composition lists, in group order', () => {
    const parts = (part: string) => withPart(group => `server/areas/${area}/${group}/${part}.ts`).map(group => `./${group}/${part}`);
    for (const part of ['schema', 'ports']) expect(reExports(`server/areas/${area}/${part}.ts`), part).toEqual(parts(part));
    for (const part of ['privacy', 'defaults']) expect(imports(`server/areas/${area}/${part}.ts`), part).toEqual(parts(part));
    const contributions = area === 'obligations' ? ['./obligations/analytics'] : [];
    expect(imports(`server/composition/${area}.ts`)).toEqual([
      ...withPart(group => `server/composition/${area}/${group}.ts`).map(group => `./${area}/${group}`), ...contributions,
    ]);
  });

  it('runs every group\'s demo part once, and the Brazil pack\'s', () => {
    const parts = [...groups, 'pack-br'].filter(group => existsSync(layer(`server/areas/${area}/${group}/demo.ts`)));
    expect(imports(`server/areas/${area}/demo.ts`).sort()).toEqual(parts.map(group => `./${group}/demo`).sort());
  });
});

/** `competencies` keeps the library, scales and profiles in its own files beside one group, `observations` (ADR 0120). */
describe('the observations group of competencies', () => {
  it('is read by the area\'s entry points and lists', () => {
    const has = (path: string) => existsSync(layer(path));
    expect(reExports('server/areas/competencies/index.ts')).toContain('./observations');
    if (has('app/areas/competencies/observations/index.ts')) expect(reExports('app/areas/competencies/index.ts')).toContain('./observations');
    for (const part of ['schema', 'ports']) {
      if (has(`server/areas/competencies/observations/${part}.ts`)) expect(reExports(`server/areas/competencies/${part}.ts`), part).toContain(`./observations/${part}`);
    }
    for (const part of ['privacy', 'defaults', 'demo']) {
      if (has(`server/areas/competencies/observations/${part}.ts`)) expect(imports(`server/areas/competencies/${part}.ts`), part).toContain(`./observations/${part}`);
    }
    expect(imports('server/composition/competencies.ts')).toContain('./competencies/observations');
  });
});
