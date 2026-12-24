import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../huvela.app';
import { fragments } from '../manifest';
import { assembleManifest } from '../manifest/assemble';
import { type ManifestFragment, defineManifestFragment } from '../manifest/fragment';
import { fragment as navigation } from '../manifest/navigation';

type NavItem = { id: string; labelKey: string; to?: string; permission?: string; disabled?: boolean; children?: NavItem[] };

const navItems = (items: readonly NavItem[]): NavItem[] => items.flatMap(item => [item, ...navItems(item.children ?? [])]);
const allNavItems = huvelaApp.nav.flatMap(section => navItems(section.items));
const declared = new Set<string>(huvelaApp.permissions.map(permission => permission.code));

/** Every leaf key of every area file of one locale, as dotted paths. */
function localeKeys(locale: string): Set<string> {
  const dir = fileURLToPath(new URL(`../i18n/locales/${locale}/`, import.meta.url));
  const keys = new Set<string>();
  const walk = (node: unknown, prefix: string) => {
    if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) walk(value, prefix ? `${prefix}.${key}` : key);
    }
    else {
      keys.add(prefix);
    }
  };
  for (const file of readdirSync(dir)) walk(JSON.parse(readFileSync(`${dir}${file}`, 'utf8')), '');
  return keys;
}

describe('the Huvela manifest', () => {
  it('gates every nav row on a permission it declares', () => {
    for (const item of allNavItems.filter(item => !item.children)) {
      expect(declared, `nav row ${item.id}`).toContain(item.permission);
    }
  });

  it('uses the destination page permission for enabled Huvela nav rows', () => {
    for (const item of allNavItems) {
      const path = item.to?.split(/[?#]/)[0];
      if (item.disabled || !path?.startsWith('/huvela')) continue;
      const page = [`${path}.vue`, `${path}/index.vue`]
        .map(path => fileURLToPath(new URL(`../app/pages${path}`, import.meta.url)))
        .find(existsSync);
      if (!page) continue; // Aliases and parameterized routes are not direct page files.
      const source = readFileSync(page, 'utf8');
      const permission = source.match(/\bpermission:\s*['"]([^'"]+)['"]/)?.[1];
      if (permission) expect(item.permission, `${item.id} → ${path}`).toBe(permission);
    }
  });

  it('grants only declared permissions in its suggested roles', () => {
    for (const [role, permissions] of Object.entries(huvelaApp.suggestedRoles)) {
      for (const permission of permissions) expect(declared, `role ${role}`).toContain(permission);
    }
  });

  it('puts every declared permission in the suggested owner role', () => {
    const owner = new Set<string>(huvelaApp.suggestedRoles.owner ?? []);
    for (const permission of declared) expect(owner, 'owner role').toContain(permission);
  });

  it('has copy for every label key in every UI locale', () => {
    const labelKeys = [
      huvelaApp.nameKey,
      ...huvelaApp.nav.flatMap(section => (section.labelKey ? [section.labelKey] : [])),
      ...allNavItems.map(item => item.labelKey),
      ...huvelaApp.permissions.map(permission => permission.labelKey),
    ];
    for (const locale of huvelaApp.uiLocales) {
      const keys = localeKeys(locale);
      for (const key of labelKeys) expect(keys, `${locale} copy`).toContain(key);
    }
  });
});

describe('the navigation of ADR 1001', () => {
  it('keeps Home shortcuts first, then For me, My team and the specialist drill-down sections', () => {
    expect(navigation.sections.map(section => section.id)).toEqual([
      'home', 'me', 'team', 'people', 'administration', 'compensation', 'talent', 'insights', 'settings', 'governance',
    ]);
    const drillDown = navigation.sections.filter(section => 'drillDown' in section && section.drillDown).map(section => section.id);
    expect(drillDown).toEqual(['me', 'team', 'people', 'administration', 'compensation', 'talent', 'insights', 'settings', 'governance']);
  });

  it('gives every drill-down section an icon', () => {
    for (const section of navigation.sections) {
      if ('drillDown' in section && section.drillDown) expect(section, section.id).toHaveProperty('icon');
    }
  });

  it('opens Home, For me and My team from their own rows', () => {
    const rows = huvelaApp.nav.flatMap(section => section.items.map(item => [section.id, item.to, item.permission]));
    expect(rows).toEqual(expect.arrayContaining([
      ['home', '/huvela', 'huvela.self.use'],
      ['me', '/huvela/me', 'huvela.self.use'],
      ['team', '/huvela/team', 'huvela.team.use'],
    ]));
  });

  it('keeps the landings first and puts related destinations a level down', () => {
    const items = (section: string) => huvelaApp.nav.find(candidate => candidate.id === section)!.items;
    expect(items('me')[0]?.to).toBe('/huvela/me');
    expect(items('team')[0]?.to).toBe('/huvela/team');
    expect(items('settings')[0]).toMatchObject({ to: '/huvela/settings', permission: 'huvela.settings.view' });
    expect(items('me').find(item => item.id === 'huvela-me-time-attendance')?.children).toContainEqual(
      expect.objectContaining({ to: '/huvela/me/time', permission: 'huvela.self.use' }),
    );
    expect(items('settings').find(item => item.id === 'huvela-settings-access-workflows')?.children).toContainEqual(
      expect.objectContaining({ to: '/huvela/settings/access/break-glass', permission: 'huvela.access.break_glass' }),
    );
    for (const section of ['me', 'team', 'settings']) expect(items(section).length).toBeLessThanOrEqual(10);
  });

  it('hands the Host no empty section', () => {
    const contributed = new Set(fragments.flatMap(([, fragment]) => (fragment.navItems ?? []).map(item => item.section)));
    expect(huvelaApp.nav.map(section => section.id)).toEqual(navigation.sections.map(section => section.id).filter(id => contributed.has(id)));
    for (const section of huvelaApp.nav) expect(section.items.length, section.id).toBeGreaterThan(0);
  });

  it('suggests self-service and team use broadly and Settings to editors', () => {
    for (const role of ['owner', 'editor', 'viewer'] as const) {
      expect(huvelaApp.suggestedRoles[role], role).toEqual(expect.arrayContaining(['huvela.self.use', 'huvela.team.use']));
    }
    expect(huvelaApp.suggestedRoles.editor).toContain('huvela.settings.view');
    expect(huvelaApp.suggestedRoles.viewer).not.toContain('huvela.settings.view');
    expect(declared).not.toContain('huvela.overview.view');
  });
});

/** The people and organisation codes and the Roles they are suggested for. */
const PEOPLE_PERMISSIONS: Record<string, readonly string[]> = {
  'huvela.directory.view': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.movements.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.people.view': ['editor', 'admin', 'owner'],
  'huvela.people.manage': ['editor', 'admin', 'owner'],
  'huvela.people.export': ['editor', 'admin', 'owner'],
  'huvela.movements.manage': ['editor', 'admin', 'owner'],
  'huvela.org.view': ['editor', 'admin', 'owner'],
  'huvela.org.manage': ['editor', 'admin', 'owner'],
  'huvela.import.prepare': ['editor', 'admin', 'owner'],
  'huvela.protected.read': ['editor', 'admin', 'owner'],
  'huvela.protected.manage': ['editor', 'admin', 'owner'],
  'huvela.people.configure': ['admin', 'owner'],
  'huvela.import.commit': ['admin', 'owner'],
  'huvela.people.merge': ['admin', 'owner'],
  'huvela.registration_number.correct': ['admin', 'owner'],
  'huvela.visibility.restrict': ['admin', 'owner'],
  'huvela.classification_review.manage': ['admin', 'owner'],
  'huvela.people.retained_read': ['admin', 'owner'],
};

/** Every people and organisation nav row, as section, route and Permission. */
const PEOPLE_NAV = [
  ['home', '/huvela/directory', 'huvela.directory.view'],
  ['me', '/huvela/me/record', 'huvela.self.use'],
  ['me', '/huvela/me/privacy', 'huvela.self.use'],
  ['team', '/huvela/team/requests', 'huvela.movements.request'],
  ['people', '/huvela/people', 'huvela.people.view'],
  ['people', '/huvela/people/movements', 'huvela.movements.manage'],
  ['people', '/huvela/people/batches', 'huvela.movements.manage'],
  ['people', '/huvela/people/reorganizations', 'huvela.org.manage'],
  ['people', '/huvela/people/change-requests', 'huvela.people.manage'],
  ['people', '/huvela/people/external-parties', 'huvela.people.manage'],
  ['people', '/huvela/people/imports', 'huvela.import.prepare'],
  ['people', '/huvela/org/units', 'huvela.org.view'],
  ['people', '/huvela/org/jobs', 'huvela.org.view'],
  ['people', '/huvela/org/cost-centres', 'huvela.org.view'],
  ['people', '/huvela/org/positions', 'huvela.org.view'],
  ['settings', '/huvela/settings/people', 'huvela.people.configure'],
];

describe('the people and organisation Manifest', () => {
  it('declares the eighteen Permissions once each, suggested to their Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(PEOPLE_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
    expect(Object.keys(PEOPLE_PERMISSIONS)).toHaveLength(18);
  });

  it('opens every page of people and organisation from a row in its section, gated by its Permission', () => {
    const rows = huvelaApp.nav.flatMap(section => navItems(section.items).filter(item => !item.children).map(item => [section.id, (item as { to?: string }).to, item.permission]));
    for (const row of PEOPLE_NAV) expect(rows, row[1]).toContainEqual(row);
  });

  it('puts the Directory in the first group, after Home and the Inbox', () => {
    const home = huvelaApp.nav.find(section => section.id === 'home');
    expect(home?.items.map(item => item.id)).toContain('huvela-directory');
    expect(home?.items[0]?.id).toBe('huvela-home');
  });

  it('groups the Structure pages in one collapsible row after the people pages', () => {
    const people = huvelaApp.nav.find(section => section.id === 'people')?.items ?? [];
    expect(people.map(item => item.id)).toEqual([
      'huvela-people', 'huvela-people-movements', 'huvela-people-batches', 'huvela-people-reorganizations',
      'huvela-people-change-requests', 'huvela-people-external-parties', 'huvela-people-imports', 'huvela-org-structure',
      'huvela-journeys', 'huvela-assets', 'huvela-issuance',
    ]);
    expect(people.find(item => item.id === 'huvela-org-structure')?.children?.map(item => item.id)).toEqual([
      'huvela-org-units', 'huvela-org-jobs', 'huvela-org-job-families', 'huvela-org-job-levels', 'huvela-org-cost-centres', 'huvela-org-positions',
    ]);
  });
});

/**
 * The foundation: every Permission and the Roles it is suggested for. The six Data Class reads are
 * suggested to the Roles that manage people (editor, admin, owner).
 */
const FOUNDATION_PERMISSIONS: Record<string, readonly string[]> = {
  'huvela.self.use': ['viewer', 'editor', 'owner'],
  'huvela.team.use': ['viewer', 'editor', 'owner'],
  'huvela.settings.view': ['editor', 'owner'],
  'huvela.country.view': ['editor', 'owner'],
  'huvela.structure.view': ['editor', 'owner'],
  'huvela.structure.manage': ['owner'],
  'huvela.access.view': ['owner'],
  'huvela.access.manage': ['owner'],
  'huvela.demo.switch': ['owner', 'admin'],
  'huvela.access.break_glass': ['editor', 'owner'],
  'huvela.compensation.read': ['editor', 'admin', 'owner'],
  'huvela.payroll_financial.read': ['editor', 'admin', 'owner'],
  'huvela.disciplinary.read': ['editor', 'admin', 'owner'],
  'huvela.health_occupational.read': ['editor', 'admin', 'owner'],
  'huvela.health_clinical.read': ['editor', 'admin', 'owner'],
  'huvela.whistleblowing_identity.read': ['editor', 'admin', 'owner'],
  'huvela.calendar.view': ['editor', 'owner'],
  'huvela.calendar.manage': ['owner'],
  'huvela.catalog.view': ['editor', 'owner'],
  'huvela.catalog.manage': ['owner'],
  'huvela.customfields.view': ['editor', 'owner'],
  'huvela.customfields.manage': ['owner'],
  'huvela.notifications.manage': ['owner'],
  'huvela.documents.view': ['editor', 'owner'],
  'huvela.documents.manage': ['editor', 'owner'],
  'huvela.templates.manage': ['owner'],
  'huvela.policies.publish': ['owner'],
  'huvela.policies.view': ['editor', 'owner'],
  'huvela.policies.manage': ['owner'],
  'huvela.agreements.view': ['editor', 'owner'],
  'huvela.agreements.manage': ['owner'],
  'huvela.agreements.confirm': ['owner'],
  'huvela.approvals.decide': ['viewer', 'editor', 'owner'],
  'huvela.approvals.manage': ['owner'],
  'huvela.tasks.use': ['viewer', 'editor', 'owner'],
  'huvela.tasks.manage': ['owner'],
  'huvela.privacy.view': ['owner'],
  'huvela.privacy.manage': ['owner'],
  'huvela.disposal.approve': ['owner'],
  'huvela.holds.manage': ['owner'],
  'huvela.restricted.view': ['owner'],
  'huvela.governance.view': ['owner'],
  'huvela.requests.manage': ['owner'],
  'huvela.audit.view': ['owner'],
  'huvela.incidents.manage': ['owner'],
  // The Ethics channel's handlers in the governance fragment.
  'huvela.ethics.handle': ['owner'],
  // The Organization minimum of anonymous questionnaires, in the questionnaire fragment.
  'huvela.questionnaire.configure': ['admin', 'owner'],
  'huvela.questionnaire.minimum_lower': ['owner'],
};

/**
 * The class Permissions of `payroll_restricted`, `compensation_planning` (ADR 0061),
 * `candidate_pay` and `talent`, with the Roles they are suggested for. `development`,
 * `internal_content` and `intranet_activity` are not sensitive and have none.
 */
const DATA_CLASS_PERMISSIONS: Record<string, readonly string[]> = {
  'huvela.payroll_restricted.read': ['admin', 'owner'],
  'huvela.payroll_restricted.manage': ['admin', 'owner'],
  'huvela.compensation_planning.read': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.candidate_pay.read': ['editor', 'admin', 'owner'],
  'huvela.talent.read': ['editor', 'admin', 'owner'],
  'huvela.talent.manage': ['admin', 'owner'],
};

/** The fragments of people and organisation, whose Permissions are listed above. */
const PEOPLE_FRAGMENTS = new Set(['org', 'people', 'import']);

/** The fragments of records and pay, whose Permissions are listed below. */
const WAVE_1_FRAGMENTS = new Set([
  'agenda', 'time-off', 'timeclock', 'worktime', 'pay', 'payroll', 'obligations', 'compensation', 'competencies', 'assets',
]);

/** The fragments of the employment cycle and the plant, whose Permissions are listed below. */
const WAVE_2_FRAGMENTS = new Set([
  'audience', 'disclosure', 'devices', 'benefits', 'goals', 'performance', 'learning', 'recruiting', 'journeys', 'safety',
  'occupational-health', 'issuance', 'wellbeing',
]);

/** The fragments of talent and voice, whose Permissions are listed below. */
const WAVE_3_FRAGMENTS = new Set([
  'action-plans', 'career', 'succession', 'services', 'climate', 'recognition', 'assessments', 'intranet',
]);

/** The fragments of insights, whose Permissions are listed below. */
const WAVE_4_FRAGMENTS = new Set(['analytics', 'insights']);

describe('the foundation Manifest', () => {
  it('declares every foundation Permission once, suggested to its Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(FOUNDATION_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });

  it('declares no Permission in a foundation fragment that the list above leaves out', () => {
    const foundation = fragments
      .filter(([module]) => !PEOPLE_FRAGMENTS.has(module) && !WAVE_1_FRAGMENTS.has(module) && !WAVE_2_FRAGMENTS.has(module)
        && !WAVE_3_FRAGMENTS.has(module) && !WAVE_4_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => ((fragment as ManifestFragment).permissions ?? []).map(permission => permission.code as string));
    expect(foundation.filter(code => !(code in FOUNDATION_PERMISSIONS) && !(code in DATA_CLASS_PERMISSIONS))).toEqual([]);
  });
});

describe('the class Permissions of the restricted Data Classes', () => {
  it('declares each once, in the access fragment, suggested to its Roles', () => {
    const access = fragments.find(([module]) => module === 'access')?.[1] as ManifestFragment | undefined;
    const accessCodes = (access?.permissions ?? []).map(permission => permission.code as string);
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(DATA_CLASS_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      expect(accessCodes, code).toContain(code);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });
});

describe('assembling the manifest from fragments', () => {
  const sections = defineManifestFragment({ sections: [{ id: 'first' }, { id: 'second' }, { id: 'empty' }] });
  const one = defineManifestFragment({
    permissions: [{ code: 'huvela.one.view', labelKey: 'huvela.one.permissions.view', group: 'one' }],
    suggestedRoles: { owner: ['huvela.one.view'], viewer: ['huvela.one.view'] },
    navItems: [
      { section: 'second', id: 'one-late', labelKey: 'huvela.one.late' },
      { section: 'first', id: 'one-a', labelKey: 'huvela.one.a' },
    ],
  });
  const two = defineManifestFragment({
    permissions: [{ code: 'huvela.two.view', labelKey: 'huvela.two.permissions.view', group: 'two' }],
    suggestedRoles: { owner: ['huvela.two.view', 'huvela.one.view'] },
    navItems: [
      { section: 'first', id: 'two-b', labelKey: 'huvela.two.b' },
      { section: 'first', id: 'two-top', labelKey: 'huvela.two.top', order: 1 },
    ],
  });

  it('merges permissions and roles in fragment order without duplicates', () => {
    const manifest = assembleManifest([sections, one, two]);
    expect(manifest.permissions.map(permission => permission.code)).toEqual(['huvela.one.view', 'huvela.two.view']);
    expect(manifest.suggestedRoles).toEqual({ owner: ['huvela.one.view', 'huvela.two.view'], viewer: ['huvela.one.view'] });
  });

  it('places items in their sections, ordered ones first, and leaves out empty sections', () => {
    const manifest = assembleManifest([sections, one, two]);
    expect(manifest.nav.map(section => [section.id, section.items.map(item => item.id)])).toEqual([
      ['first', ['two-top', 'one-a', 'two-b']],
      ['second', ['one-late']],
    ]);
    expect(manifest.nav[0]?.items[0]).toEqual({ id: 'two-top', labelKey: 'huvela.two.top' });
  });

  it('refuses a permission declared twice', () => {
    expect(() => assembleManifest([sections, one, one])).toThrow(/huvela\.one\.view/);
  });

  it('refuses a section declared twice', () => {
    expect(() => assembleManifest([sections, sections])).toThrow(/first/);
  });

  it('refuses an item in a section nobody declares', () => {
    expect(() => assembleManifest([one])).toThrow(/one-late/);
  });

  it('combines leaves from separate fragments in one accordion without adding a permission gate', () => {
    const group = { section: 'first', id: 'shared', labelKey: 'test.shared' };
    const declaration = defineManifestFragment({ navGroups: [group, { ...group, id: 'unused' }] });
    const earlier = defineManifestFragment({ navItems: [{ section: 'first', navGroup: 'shared', id: 'early', labelKey: 'test.early', order: 1, permission: 'huvela.one.view' }] });
    const later = defineManifestFragment({ navGroupBySection: { first: 'shared' }, navItems: [{ section: 'first', id: 'late', labelKey: 'test.late', permission: 'huvela.two.view' }] });
    const [first] = assembleManifest([sections, one, later, declaration, earlier]).nav;
    expect(first?.items).toEqual([
      { id: 'shared', labelKey: 'test.shared', children: [
        { id: 'early', labelKey: 'test.early', permission: 'huvela.one.view' },
        { id: 'late', labelKey: 'test.late', permission: 'huvela.two.view' },
      ] },
      { id: 'one-a', labelKey: 'huvela.one.a' },
    ]);
  });

  it('refuses to put a leaf into an unknown group', () => {
    const typo = defineManifestFragment({ navItems: [{ section: 'first', navGroup: 'typo', id: 'mistake', labelKey: 'test' }] });
    expect(() => assembleManifest([sections, typo])).toThrow(/mistake.*typo/);
  });
});

/** The source of the page a route opens, or null when no page file is found. */
function pageSource(route: string): string | null {
  const base = route.replace(/[?#].*$/, '').replace(/^\/huvela\/?/, '');
  for (const candidate of [`${base}.vue`, `${base}/index.vue`]) {
    const file = fileURLToPath(new URL(`../app/pages/huvela/${candidate}`, import.meta.url));
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  return null;
}

describe('the rows of pages that are not built yet', () => {
  const isPlaceholder = (route: string) => (pageSource(route) ?? '').includes('placeholder.title');

  it('are disabled in the Manifest, so a landing says they are coming and the sidebar greys them', () => {
    const rows = huvelaApp.nav.filter(section => section.id === 'me').flatMap(section => navItems(section.items)).filter(item => item.to);
    for (const row of rows) {
      expect(row.disabled === true, `${row.id} (${row.to}) is ${isPlaceholder(row.to!) ? 'a placeholder page: set disabled: true' : 'a built page: remove disabled: true'} in its Manifest fragment`).toBe(isPlaceholder(row.to!));
    }
  });
});

/**
 * Records and pay: the Permissions of each module and the Roles
 * they are suggested for. The class Permissions (`huvela.payroll_restricted.*`,
 * `huvela.compensation_planning.read`) are the access kernel's and listed above; the kiosk's
 * `huvela.timeclock.kiosk` waits for the `devices` kernel.
 */
const WAVE_1_PERMISSIONS: Record<string, readonly string[]> = {
  // agenda
  'huvela.agenda.view': ['editor', 'admin', 'owner'],
  'huvela.agenda.manage': ['admin', 'owner'],
  // time-off
  'huvela.time_off.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.time_off.view': ['editor', 'admin', 'owner'],
  'huvela.time_off.manage': ['editor', 'admin', 'owner'],
  'huvela.time_off.program': ['editor', 'admin', 'owner'],
  'huvela.time_off.export': ['editor', 'admin', 'owner'],
  'huvela.time_off.override': ['admin', 'owner'],
  'huvela.time_off.backdate': ['admin', 'owner'],
  'huvela.time_off.balances_adjust': ['admin', 'owner'],
  'huvela.time_off.configure': ['admin', 'owner'],
  'huvela.time_off.certificates_review': ['admin', 'owner'],
  // timeclock
  'huvela.timeclock.punch': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.timeclock.manage': ['editor', 'admin', 'owner'],
  'huvela.timeclock.inspect': ['editor', 'admin', 'owner'],
  'huvela.timeclock.register': ['admin', 'owner'],
  // worktime
  'huvela.rosters.plan': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.rosters.publish': ['viewer', 'editor', 'admin', 'owner'],
  // A manager acknowledges a report's findings under the area's own code.
  'huvela.time.acknowledge': ['viewer', 'editor', 'admin', 'owner'],
  // The worker and the manager ask for treatment under the area's own code.
  'huvela.time.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.time.review': ['viewer', 'editor', 'admin', 'owner'],
  // Worker and manager ask Overtime Authorisations under the area's own code.
  'huvela.overtime.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.time.view': ['editor', 'admin', 'owner'],
  'huvela.time.treat': ['editor', 'admin', 'owner'],
  'huvela.time.close': ['editor', 'admin', 'owner'],
  'huvela.time.export': ['editor', 'admin', 'owner'],
  'huvela.time.reopen': ['admin', 'owner'],
  'huvela.time.configure': ['admin', 'owner'],
  'huvela.hour_bank.adjust': ['admin', 'owner'],
  // pay A worker reads their own pay under a code of the pay area, open to workers only.
  'huvela.pay.view_own': ['viewer', 'editor', 'admin', 'owner'],
  // A worker asks for their own payment account change under the self rule.
  'huvela.pay.request_account': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.pay.view': ['editor', 'admin', 'owner'],
  'huvela.pay.manage': ['editor', 'admin', 'owner'],
  'huvela.pay.classify': ['admin', 'owner'],
  'huvela.pay.decide_account': ['admin', 'owner'],
  'huvela.pay.decide_floor_exception': ['admin', 'owner'],
  'huvela.pay.configure': ['admin', 'owner'],
  // payroll
  'huvela.payroll.view_own': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.payroll.ask': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.payroll.view': ['editor', 'admin', 'owner'],
  'huvela.payroll.prepare': ['editor', 'admin', 'owner'],
  'huvela.payroll.exchange': ['editor', 'admin', 'owner'],
  'huvela.payroll.publish': ['editor', 'admin', 'owner'],
  'huvela.payroll.approve': ['admin', 'owner'],
  'huvela.payroll.waive': ['admin', 'owner'],
  'huvela.payroll.reopen': ['admin', 'owner'],
  'huvela.payroll.configure': ['admin', 'owner'],
  'huvela.payroll.switch_engine': ['admin', 'owner'],
  // obligations
  'huvela.obligations.view': ['editor', 'admin', 'owner'],
  'huvela.obligations.manage': ['editor', 'admin', 'owner'],
  'huvela.filings.approve': ['editor', 'admin', 'owner'],
  'huvela.obligations.configure': ['admin', 'owner'],
  // compensation
  'huvela.total_reward.view_own': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.benefit_choices.elect': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.pay_reviews.plan': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.variable_pay.nominate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.compensation.view': ['editor', 'admin', 'owner'],
  'huvela.pay_structures.manage': ['editor', 'admin', 'owner'],
  'huvela.pay_reviews.manage': ['editor', 'admin', 'owner'],
  'huvela.variable_pay.manage': ['editor', 'admin', 'owner'],
  'huvela.benefit_choices.manage': ['editor', 'admin', 'owner'],
  'huvela.pay_equity.view': ['editor', 'admin', 'owner'],
  'huvela.people_cost.view': ['editor', 'admin', 'owner'],
  'huvela.people_budget_plan.view': ['editor', 'admin', 'owner'],
  'huvela.people_budget_plan.manage': ['admin', 'owner'],
  'huvela.pay_structures.publish': ['admin', 'owner'],
  'huvela.pay_reviews.launch': ['admin', 'owner'],
  'huvela.pay_reviews.release': ['admin', 'owner'],
  'huvela.compensation.export': ['admin', 'owner'],
  'huvela.variable_pay.classify': ['admin', 'owner'],
  'huvela.variable_pay.deliver': ['admin', 'owner'],
  'huvela.pay_equity.run': ['admin', 'owner'],
  'huvela.pay_equity.outliers': ['admin', 'owner'],
  'huvela.people_budget.manage': ['admin', 'owner'],
  'huvela.compensation.configure': ['admin', 'owner'],
  // competencies
  'huvela.competencies.view': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.competencies.manage': ['editor', 'admin', 'owner'],
  // `huvela.competencies.assess` belongs to the observations group: every Role, since it reaches
  // only one's reports or a Grant's cover.
  'huvela.competencies.assess': ['viewer', 'editor', 'admin', 'owner'],
  // assets
  'huvela.assets.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.work_access.review': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.assets.view': ['editor', 'admin', 'owner'],
  'huvela.assets.manage': ['editor', 'admin', 'owner'],
  'huvela.work_access.view': ['editor', 'admin', 'owner'],
  'huvela.work_access.fulfil': ['editor', 'admin', 'owner'],
  'huvela.assets.configure': ['admin', 'owner'],
  'huvela.work_access.configure': ['admin', 'owner'],
  'huvela.assets.charge_refer': ['admin', 'owner'],
};

/** Records and pay: every nav row, as section, route and Permission. */
const WAVE_1_NAV = [
  // agenda
  ['administration', '/huvela/agenda', 'huvela.agenda.view'],
  ['settings', '/huvela/settings/agenda', 'huvela.agenda.manage'],
  // time-off
  ['me', '/huvela/me/time-off', 'huvela.self.use'],
  ['team', '/huvela/team/time-off', 'huvela.team.use'],
  ['administration', '/huvela/time-off', 'huvela.time_off.view'],
  ['administration', '/huvela/time-off/vacation', 'huvela.time_off.view'],
  ['settings', '/huvela/settings/time-off', 'huvela.time_off.configure'],
  // timeclock
  ['me', '/huvela/me/time', 'huvela.self.use'],
  // worktime
  ['team', '/huvela/team/time', 'huvela.team.use'],
  ['administration', '/huvela/time', 'huvela.time.view'],
  ['settings', '/huvela/settings/time', 'huvela.time.configure'],
  // pay
  ['me', '/huvela/me/pay', 'huvela.self.use'],
  ['administration', '/huvela/pay/recurring', 'huvela.pay.view'],
  ['administration', '/huvela/pay/authorisations', 'huvela.payroll_restricted.read'],
  ['administration', '/huvela/pay/oppositions', 'huvela.protected.read'],
  ['administration', '/huvela/pay/classifications', 'huvela.pay.view'],
  ['administration', '/huvela/pay/accounts', 'huvela.pay.decide_account'],
  ['administration', '/huvela/pay/adjustments', 'huvela.pay.manage'],
  ['settings', '/huvela/settings/pay', 'huvela.pay.configure'],
  // payroll
  ['me', '/huvela/me/statements', 'huvela.self.use'],
  ['administration', '/huvela/payroll', 'huvela.payroll.view'],
  ['administration', '/huvela/payroll/late-inputs', 'huvela.payroll.view'],
  ['administration', '/huvela/payroll/questions', 'huvela.payroll.prepare'],
  ['settings', '/huvela/settings/payroll', 'huvela.payroll.configure'],
  // obligations
  ['administration', '/huvela/obligations', 'huvela.obligations.view'],
  ['administration', '/huvela/obligations/filings', 'huvela.obligations.view'],
  ['settings', '/huvela/settings/obligations', 'huvela.obligations.configure'],
  // compensation
  ['me', '/huvela/me/variable', 'huvela.self.use'],
  ['team', '/huvela/team/pay', 'huvela.team.use'],
  ['team', '/huvela/team/spot-awards', 'huvela.variable_pay.nominate'],
  ['compensation', '/huvela/compensation', 'huvela.compensation.view'],
  ['compensation', '/huvela/compensation/grades', 'huvela.compensation.view'],
  ['compensation', '/huvela/compensation/structures', 'huvela.compensation.view'],
  ['compensation', '/huvela/compensation/policies', 'huvela.compensation.view'],
  ['compensation', '/huvela/compensation/reviews', 'huvela.pay_reviews.manage'],
  ['compensation', '/huvela/compensation/requests', 'huvela.pay_reviews.manage'],
  ['compensation', '/huvela/compensation/variable', 'huvela.variable_pay.manage'],
  ['compensation', '/huvela/compensation/variable/spot-awards', 'huvela.variable_pay.manage'],
  ['compensation', '/huvela/compensation/benefits', 'huvela.benefit_choices.manage'],
  ['compensation', '/huvela/compensation/benefits/windows', 'huvela.benefit_choices.manage'],
  ['compensation', '/huvela/compensation/benefits/elections', 'huvela.benefit_choices.manage'],
  ['compensation', '/huvela/compensation/benefits/life-events', 'huvela.benefit_choices.manage'],
  ['compensation', '/huvela/compensation/equity', 'huvela.pay_equity.view'],
  ['compensation', '/huvela/compensation/equity/reports', 'huvela.pay_equity.run'],
  ['compensation', '/huvela/compensation/cost', 'huvela.people_cost.view'],
  ['compensation', '/huvela/compensation/budgets', 'huvela.people_budget_plan.view'],
  ['settings', '/huvela/settings/compensation', 'huvela.compensation.configure'],
  // competencies
  ['talent', '/huvela/competencies', 'huvela.competencies.view'],
  ['talent', '/huvela/competencies/profiles', 'huvela.competencies.view'],
  ['talent', '/huvela/competencies/scales', 'huvela.competencies.view'],
  ['me', '/huvela/me/competencies', 'huvela.self.use'],
  ['team', '/huvela/team/competencies', 'huvela.team.use'],
  // assets
  ['me', '/huvela/me/equipment', 'huvela.self.use'],
  ['people', '/huvela/assets', 'huvela.assets.view'],
  ['people', '/huvela/assets/inventory', 'huvela.assets.view'],
  ['people', '/huvela/assets/work-access', 'huvela.work_access.view'],
  ['settings', '/huvela/settings/assets', 'huvela.assets.configure'],
];

describe('the records and pay Manifest', () => {
  it('declares every Permission once, suggested to its Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(WAVE_1_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });

  it('declares no other Permission in a records and pay fragment', () => {
    const declaredHere = fragments
      .filter(([module]) => WAVE_1_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => ((fragment as ManifestFragment).permissions ?? []).map(permission => permission.code as string));
    expect(declaredHere.filter(code => !(code in WAVE_1_PERMISSIONS))).toEqual([]);
  });

  it('opens every page from a row in its section, gated by its Permission', () => {
    const rows = huvelaApp.nav.flatMap(section => navItems(section.items).filter(item => !item.children).map(item => [section.id, (item as { to?: string }).to, item.permission]));
    for (const row of WAVE_1_NAV) expect(rows, row[1]).toContainEqual(row);
  });

  it('disables every row whose page is still a placeholder, in every section', () => {
    const rows = fragments
      .filter(([module]) => WAVE_1_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => navItems(((fragment as ManifestFragment).navItems ?? []) as readonly NavItem[]))
      .filter(item => item.to);
    for (const row of rows) {
      const source = pageSource(row.to!);
      expect(source, `${row.id} (${row.to}) has no page`).not.toBeNull();
      expect(row.disabled === true, `${row.id} (${row.to})`).toBe((source ?? '').includes('placeholder.title'));
    }
  });
});

/**
 * The employment cycle and the plant: the Permissions of each module and the Roles they are
 * suggested for. Class Permissions (`huvela.talent.read`, `huvela.candidate_pay.read`) are the access
 * kernel's and listed above; `huvela.competencies.assess` belongs to the observations group of
 * `competencies`; `huvela.devices.manage` is the `devices` kernel's (ADR 0173). The App Kit takes
 * only `<app>.<resource>.<action>`, so four-part codes
 * (`huvela.recruiting.offers.manage`, `huvela.performance.contest.decide`) join their last two
 * parts with an underscore (underscores inside a segment).
 */
const WAVE_2_PERMISSIONS: Record<string, readonly string[]> = {
  // audience
  'huvela.audiences.use': ['admin', 'owner'],
  // devices
  'huvela.devices.manage': ['admin', 'owner'],
  // benefits
  'huvela.benefits.view': ['editor', 'admin', 'owner'],
  'huvela.benefits.self': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.benefits.manage': ['editor', 'admin', 'owner'],
  'huvela.benefits.configure': ['admin', 'owner'],
  // goals
  'huvela.goals.use': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.goals.manage': ['editor', 'admin', 'owner'],
  'huvela.goals.indicators': ['editor', 'admin', 'owner'],
  'huvela.goals.export': ['admin', 'owner'],
  'huvela.goals.configure': ['admin', 'owner'],
  'huvela.goals.reopen': ['admin', 'owner'],
  'huvela.goals.confidential': ['admin', 'owner'],
  // performance (`participate`: the area's own capability for the self, reporting-line and
  // Involvement Rules)
  'huvela.performance.participate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.performance.view': ['editor', 'admin', 'owner'],
  'huvela.performance.manage': ['editor', 'admin', 'owner'],
  'huvela.performance.calibrate': ['editor', 'admin', 'owner'],
  'huvela.performance.adverse_impact_read': ['admin', 'owner'],
  'huvela.performance.moderate': ['editor', 'admin', 'owner'],
  'huvela.performance.contest_decide': ['editor', 'admin', 'owner'],
  'huvela.performance.export': ['editor', 'admin', 'owner'],
  'huvela.performance.results_read': ['editor', 'admin', 'owner'],
  'huvela.performance.configure': ['admin', 'owner'],
  'huvela.performance.results_amend': ['admin', 'owner'],
  // learning
  'huvela.learning.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.learning.teach': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.learning.my_records': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.learning.team': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.learning.view': ['editor', 'admin', 'owner'],
  'huvela.learning.manage': ['editor', 'admin', 'owner'],
  'huvela.learning.record': ['editor', 'admin', 'owner'],
  'huvela.learning.compliance': ['editor', 'admin', 'owner'],
  'huvela.learning.recognise': ['admin', 'owner'],
  'huvela.learning.exempt': ['admin', 'owner'],
  'huvela.learning.correct': ['admin', 'owner'],
  'huvela.learning.configure': ['admin', 'owner'],
  // recruiting
  'huvela.recruiting.requisitions_request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.recruiting.participate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.recruiting.view': ['editor', 'admin', 'owner'],
  'huvela.recruiting.manage': ['editor', 'admin', 'owner'],
  'huvela.recruiting.requisitions_manage': ['editor', 'admin', 'owner'],
  'huvela.recruiting.offers_manage': ['editor', 'admin', 'owner'],
  'huvela.recruiting.talent_search': ['editor', 'admin', 'owner'],
  'huvela.recruiting.insights_view': ['editor', 'admin', 'owner'],
  'huvela.recruiting.offers_authorize': ['admin', 'owner'],
  'huvela.recruiting.configure': ['admin', 'owner'],
  'huvela.recruiting.export': ['admin', 'owner'],
  'huvela.recruiting.confidential_view': ['admin', 'owner'],
  // journeys
  'huvela.offboarding.request': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.hiring.participate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.journeys.view': ['editor', 'admin', 'owner'],
  'huvela.journeys.manage': ['editor', 'admin', 'owner'],
  'huvela.hiring.view': ['editor', 'admin', 'owner'],
  'huvela.hiring.manage': ['editor', 'admin', 'owner'],
  'huvela.offboarding.view': ['editor', 'admin', 'owner'],
  'huvela.offboarding.manage': ['editor', 'admin', 'owner'],
  'huvela.alumni.manage': ['editor', 'admin', 'owner'],
  'huvela.alumni.participate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.journeys.configure': ['admin', 'owner'],
  'huvela.journeys.waive': ['admin', 'owner'],
  'huvela.offboarding.undisclosed': ['admin', 'owner'],
  'huvela.offboarding.legal_review': ['admin', 'owner'],
  'huvela.exit_interviews.read': ['admin', 'owner'],
  'huvela.rehire_notes.read': ['admin', 'owner'],
  'huvela.rehire_notes.manage': ['admin', 'owner'],
  'huvela.offboarding.early_revocation': ['owner'],
  // safety
  'huvela.safety.view': ['editor', 'admin', 'owner'],
  'huvela.safety.hazard_pay_view': ['editor', 'admin', 'owner'],
  'huvela.safety.exposure_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.authorizations_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.equipment_issue': ['editor', 'admin', 'owner'],
  'huvela.safety.occurrences_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.accident_reports_decide': ['editor', 'admin', 'owner'],
  'huvela.safety.actions_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.committee_view': ['editor', 'admin', 'owner'],
  'huvela.safety.committee_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.documents_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.psychosocial_manage': ['editor', 'admin', 'owner'],
  'huvela.safety.psychosocial_summary': ['editor', 'admin', 'owner'],
  'huvela.safety.statistics_view': ['editor', 'admin', 'owner'],
  'huvela.safety.export': ['admin', 'owner'],
  'huvela.safety.configure': ['admin', 'owner'],
  // occupational-health
  'huvela.occupational_health.view': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.exams_manage': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.determine': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.adaptation_manage': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.attestation_transcribe': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.quota_assess': ['editor', 'admin', 'owner'],
  'huvela.occupational_health.override': ['admin', 'owner'],
  'huvela.occupational_health.export': ['admin', 'owner'],
  'huvela.occupational_health.configure': ['admin', 'owner'],
  // issuance
  'huvela.issuance.perform': ['editor', 'admin', 'owner'],
  'huvela.issuance.pending_view': ['editor', 'admin', 'owner'],
  'huvela.issuance.confirm_on_behalf': ['editor', 'admin', 'owner'],
  // wellbeing
  'huvela.wellbeing.view': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.wellbeing.manage': ['editor', 'admin', 'owner'],
  'huvela.wellbeing.roster': ['owner'],
  'huvela.wellbeing.reports': ['owner'],
};

/** Employment cycle and plant: every nav row, as section, route and Permission. */
const WAVE_2_NAV = [
  // devices
  ['settings', '/huvela/settings/devices', 'huvela.devices.manage'],
  // benefits
  ['me', '/huvela/me/benefits', 'huvela.benefits.self'],
  ['compensation', '/huvela/benefits', 'huvela.benefits.view'],
  ['compensation', '/huvela/benefits/enrolments', 'huvela.benefits.view'],
  ['compensation', '/huvela/benefits/eligibility', 'huvela.benefits.view'],
  ['compensation', '/huvela/benefits/providers', 'huvela.benefits.view'],
  ['compensation', '/huvela/benefits/continuations', 'huvela.benefits.view'],
  ['settings', '/huvela/settings/benefits', 'huvela.benefits.configure'],
  // goals
  ['me', '/huvela/me/goals', 'huvela.goals.use'],
  ['team', '/huvela/team/goals', 'huvela.team.use'],
  ['talent', '/huvela/goals', 'huvela.goals.use'],
  ['talent', '/huvela/goals/tree', 'huvela.goals.use'],
  ['talent', '/huvela/goals/map', 'huvela.goals.use'],
  ['talent', '/huvela/goals/indicators', 'huvela.goals.use'],
  ['talent', '/huvela/goals/rituals', 'huvela.goals.use'],
  ['talent', '/huvela/goals/cycles', 'huvela.goals.manage'],
  ['settings', '/huvela/settings/goals', 'huvela.goals.configure'],
  // performance
  ['me', '/huvela/me/performance', 'huvela.self.use'],
  ['me', '/huvela/me/growth', 'huvela.self.use'],
  ['team', '/huvela/team/performance', 'huvela.team.use'],
  ['team', '/huvela/team/growth', 'huvela.team.use'],
  ['talent', '/huvela/performance', 'huvela.performance.view'],
  ['talent', '/huvela/performance/cycles', 'huvela.performance.view'],
  ['talent', '/huvela/performance/calibration', 'huvela.performance.calibrate'],
  ['talent', '/huvela/performance/talent', 'huvela.talent.read'],
  ['talent', '/huvela/performance/templates', 'huvela.performance.configure'],
  ['settings', '/huvela/settings/performance', 'huvela.performance.configure'],
  // learning
  ['me', '/huvela/me/learning', 'huvela.learning.my_records'],
  ['me', '/huvela/me/teaching', 'huvela.learning.teach'],
  ['team', '/huvela/team/learning', 'huvela.learning.team'],
  ['talent', '/huvela/learning', 'huvela.learning.view'],
  ['talent', '/huvela/learning/catalogue', 'huvela.learning.view'],
  ['talent', '/huvela/learning/sessions', 'huvela.learning.view'],
  ['talent', '/huvela/learning/paths', 'huvela.learning.view'],
  ['talent', '/huvela/learning/requests', 'huvela.learning.view'],
  ['talent', '/huvela/learning/records', 'huvela.learning.view'],
  ['talent', '/huvela/learning/effectiveness', 'huvela.learning.view'],
  ['talent', '/huvela/learning/mentoring', 'huvela.learning.view'],
  ['talent', '/huvela/learning/compliance', 'huvela.learning.compliance'],
  ['talent', '/huvela/learning/certifications', 'huvela.learning.compliance'],
  ['talent', '/huvela/learning/recognitions', 'huvela.learning.recognise'],
  ['settings', '/huvela/settings/learning', 'huvela.learning.configure'],
  // recruiting
  ['me', '/huvela/me/interviews', 'huvela.recruiting.participate'],
  ['me', '/huvela/me/openings', 'huvela.self.use'],
  ['team', '/huvela/team/hiring', 'huvela.recruiting.participate'],
  ['talent', '/huvela/recruiting', 'huvela.recruiting.view'],
  ['talent', '/huvela/recruiting/requisitions', 'huvela.recruiting.view'],
  ['talent', '/huvela/recruiting/openings', 'huvela.recruiting.view'],
  ['talent', '/huvela/recruiting/talent', 'huvela.recruiting.talent_search'],
  ['talent', '/huvela/recruiting/intake', 'huvela.recruiting.manage'],
  ['talent', '/huvela/recruiting/interviews', 'huvela.recruiting.view'],
  ['talent', '/huvela/recruiting/offers', 'huvela.recruiting.offers_manage'],
  ['talent', '/huvela/recruiting/insights', 'huvela.recruiting.insights_view'],
  ['settings', '/huvela/settings/recruiting', 'huvela.recruiting.configure'],
  // journeys
  ['me', '/huvela/me/hiring', 'huvela.hiring.participate'],
  ['me', '/huvela/me/journey', 'huvela.self.use'],
  ['team', '/huvela/team/journeys', 'huvela.team.use'],
  ['people', '/huvela/journeys', 'huvela.journeys.view'],
  ['people', '/huvela/journeys/hiring', 'huvela.hiring.view'],
  ['people', '/huvela/journeys/offboarding', 'huvela.offboarding.view'],
  ['people', '/huvela/journeys/alumni', 'huvela.alumni.manage'],
  ['settings', '/huvela/settings/journeys', 'huvela.journeys.configure'],
  // safety
  ['me', '/huvela/me/health-safety', 'huvela.self.use'],
  ['me', '/huvela/me/report', 'huvela.self.use'],
  ['team', '/huvela/team/safety', 'huvela.team.use'],
  ['administration', '/huvela/safety', 'huvela.safety.view'],
  ['administration', '/huvela/safety/exposure', 'huvela.safety.view'],
  ['administration', '/huvela/safety/requirements', 'huvela.safety.view'],
  ['administration', '/huvela/safety/authorizations', 'huvela.safety.authorizations_manage'],
  ['administration', '/huvela/safety/equipment', 'huvela.safety.equipment_issue'],
  ['administration', '/huvela/safety/occurrences', 'huvela.safety.occurrences_manage'],
  ['administration', '/huvela/safety/accident-reports', 'huvela.safety.occurrences_manage'],
  ['administration', '/huvela/safety/actions', 'huvela.safety.view'],
  ['administration', '/huvela/safety/inspections', 'huvela.safety.view'],
  ['administration', '/huvela/safety/committee', 'huvela.safety.committee_view'],
  ['administration', '/huvela/safety/documents', 'huvela.safety.documents_manage'],
  ['administration', '/huvela/safety/psychosocial', 'huvela.safety.psychosocial_manage'],
  ['administration', '/huvela/safety/statistics', 'huvela.safety.statistics_view'],
  ['settings', '/huvela/settings/health-safety', 'huvela.safety.configure'],
  // occupational-health
  ['administration', '/huvela/health/exams', 'huvela.occupational_health.view'],
  ['administration', '/huvela/health/determinations', 'huvela.occupational_health.determine'],
  ['administration', '/huvela/health/adaptation', 'huvela.occupational_health.adaptation_manage'],
  ['administration', '/huvela/health/quota', 'huvela.occupational_health.quota_assess'],
  // issuance
  ['me', '/huvela/me/received', 'huvela.self.use'],
  ['team', '/huvela/team/received', 'huvela.team.use'],
  ['people', '/huvela/issuance', 'huvela.issuance.perform'],
  ['people', '/huvela/issuance/pending', 'huvela.issuance.pending_view'],
  // wellbeing
  ['me', '/huvela/me/wellbeing', 'huvela.wellbeing.view'],
  ['talent', '/huvela/wellbeing/manage', 'huvela.wellbeing.manage'],
];

describe('the employment cycle and plant Manifest', () => {
  it('declares every Permission once, suggested to its Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(WAVE_2_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });

  it('declares no other Permission in an employment cycle or plant fragment', () => {
    const declaredHere = fragments
      .filter(([module]) => WAVE_2_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => ((fragment as ManifestFragment).permissions ?? []).map(permission => permission.code as string));
    expect(declaredHere.filter(code => !(code in WAVE_2_PERMISSIONS))).toEqual([]);
  });

  it('opens every page from a row in its section, gated by its Permission', () => {
    const rows = huvelaApp.nav.flatMap(section => navItems(section.items).filter(item => !item.children).map(item => [section.id, (item as { to?: string }).to, item.permission]));
    for (const row of WAVE_2_NAV) expect(rows, row[1]).toContainEqual(row);
  });

  it('disables every row whose page is still a placeholder, in every section', () => {
    const rows = fragments
      .filter(([module]) => WAVE_2_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => navItems(((fragment as ManifestFragment).navItems ?? []) as readonly NavItem[]))
      .filter(item => item.to);
    for (const row of rows) {
      const source = pageSource(row.to!);
      expect(source, `${row.id} (${row.to}) has no page`).not.toBeNull();
      expect(row.disabled === true, `${row.id} (${row.to})`).toBe((source ?? '').includes('placeholder.title'));
    }
  });
});

/**
 * Talent and voice: the Permissions of each module and the Roles they are suggested for.
 * `huvela.talent.manage` is the access kernel's, `huvela.questionnaire.configure` and
 * `huvela.questionnaire.minimum_lower` the questionnaire kernel's, and `huvela.audiences.use` the
 * audience kernel's; `action-plans` declares none (ADR 0172). Four-part codes join their last two
 * parts with an underscore, as above.
 */
const WAVE_3_PERMISSIONS: Record<string, readonly string[]> = {
  // services
  'huvela.services.for_me': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.services.handle': ['editor', 'admin', 'owner'],
  'huvela.knowledge.write': ['editor', 'admin', 'owner'],
  'huvela.services.configure': ['admin', 'owner'],
  'huvela.services.report': ['admin', 'owner'],
  // career
  'huvela.career.self': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.career.team': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.career.promotions_nominate': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.career.opportunities_host': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.career.view': ['editor', 'admin', 'owner'],
  'huvela.career.manage': ['editor', 'admin', 'owner'],
  'huvela.career.discover': ['editor', 'admin', 'owner'],
  'huvela.career.promotions_manage': ['admin', 'owner'],
  'huvela.career.configure': ['admin', 'owner'],
  // succession
  'huvela.succession.propose': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.succession.read': ['admin', 'owner'],
  'huvela.succession.manage': ['admin', 'owner'],
  'huvela.succession.export': ['admin', 'owner'],
  'huvela.succession.configure': ['admin', 'owner'],
  // climate
  'huvela.climate_results.team': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.climate_plans.team': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.climate.view': ['editor', 'admin', 'owner'],
  'huvela.climate.manage': ['editor', 'admin', 'owner'],
  'huvela.climate_plans.manage': ['editor', 'admin', 'owner'],
  'huvela.climate_results.read': ['admin', 'owner'],
  'huvela.climate_results.export': ['admin', 'owner'],
  'huvela.climate.configure': ['admin', 'owner'],
  'huvela.climate_comments.review': ['owner'],
  // recognition
  'huvela.recognition.use': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.recognition.moderate': ['editor', 'admin', 'owner'],
  'huvela.recognition.configure': ['admin', 'owner'],
  // assessments
  'huvela.assessments.use': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.assessments.manage': ['admin', 'owner'],
  'huvela.assessments.apply': ['owner'],
  // intranet
  'huvela.intranet.view': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.intranet.post': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.intranet.attest': ['viewer', 'editor', 'admin', 'owner'],
  'huvela.intranet.events_manage': ['editor', 'admin', 'owner'],
  'huvela.intranet.announce': ['admin', 'owner'],
  'huvela.intranet.spaces_manage': ['admin', 'owner'],
  'huvela.intranet.library_manage': ['admin', 'owner'],
  'huvela.intranet.moderate': ['admin', 'owner'],
  'huvela.intranet.readership_view': ['admin', 'owner'],
  'huvela.intranet.configure': ['owner'],
  'huvela.intranet.boards_manage': ['owner'],
  'huvela.intranet.alert': ['owner'],
  'huvela.intranet.moderation_access': ['owner'],
  'huvela.intranet.moderation_approve': ['owner'],
};

/** Talent and voice: every nav row, as section, route and Permission. */
const WAVE_3_NAV = [
  // services
  ['me', '/huvela/me/services', 'huvela.self.use'],
  ['me', '/huvela/me/requests', 'huvela.self.use'],
  ['talent', '/huvela/services', 'huvela.services.handle'],
  ['settings', '/huvela/settings/services', 'huvela.services.configure'],
  // career
  ['me', '/huvela/me/career', 'huvela.self.use'],
  ['me', '/huvela/me/hosting', 'huvela.career.opportunities_host'],
  ['team', '/huvela/team/career', 'huvela.team.use'],
  ['talent', '/huvela/career', 'huvela.career.view'],
  ['talent', '/huvela/career/opportunities', 'huvela.career.view'],
  ['talent', '/huvela/career/promotions', 'huvela.career.view'],
  ['settings', '/huvela/settings/career', 'huvela.career.configure'],
  // succession
  ['team', '/huvela/team/succession', 'huvela.succession.propose'],
  ['talent', '/huvela/succession', 'huvela.succession.read'],
  ['talent', '/huvela/succession/plans', 'huvela.succession.read'],
  ['talent', '/huvela/succession/pools', 'huvela.succession.read'],
  ['talent', '/huvela/succession/reviews', 'huvela.succession.read'],
  ['settings', '/huvela/settings/succession', 'huvela.succession.configure'],
  // climate
  ['me', '/huvela/me/listening', 'huvela.self.use'],
  ['team', '/huvela/team/listening', 'huvela.climate_results.team'],
  ['talent', '/huvela/climate/surveys', 'huvela.climate.view'],
  ['talent', '/huvela/climate/plans', 'huvela.climate_plans.team'],
  ['talent', '/huvela/climate/bank', 'huvela.climate.manage'],
  ['settings', '/huvela/settings/engagement', 'huvela.climate.configure'],
  // recognition
  ['talent', '/huvela/recognition', 'huvela.recognition.use'],
  ['talent', '/huvela/recognition/mine', 'huvela.recognition.use'],
  ['talent', '/huvela/recognition/moderation', 'huvela.recognition.moderate'],
  // assessments
  ['me', '/huvela/me/assessments', 'huvela.assessments.use'],
  ['talent', '/huvela/assessments/instruments', 'huvela.assessments.manage'],
  ['talent', '/huvela/assessments/campaigns', 'huvela.assessments.manage'],
  ['talent', '/huvela/assessments/professional', 'huvela.assessments.apply'],
  // intranet
  ['home', '/huvela/feed', 'huvela.intranet.view'],
  ['me', '/huvela/me/confirmations', 'huvela.self.use'],
  ['talent', '/huvela/intranet/planning', 'huvela.intranet.announce'],
  ['talent', '/huvela/intranet/moderation', 'huvela.intranet.moderate'],
  ['talent', '/huvela/intranet/moderation-access', 'huvela.intranet.moderation_access'],
  ['talent', '/huvela/intranet/spaces', 'huvela.intranet.spaces_manage'],
  ['talent', '/huvela/intranet/boards', 'huvela.intranet.boards_manage'],
  ['talent', '/huvela/intranet/library', 'huvela.intranet.library_manage'],
  ['settings', '/huvela/settings/intranet', 'huvela.intranet.configure'],
];

describe('the talent and voice Manifest', () => {
  it('declares every Permission once, suggested to its Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(WAVE_3_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });

  it('declares no other Permission in a talent or voice fragment', () => {
    const declaredHere = fragments
      .filter(([module]) => WAVE_3_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => ((fragment as ManifestFragment).permissions ?? []).map(permission => permission.code as string));
    expect(declaredHere.filter(code => !(code in WAVE_3_PERMISSIONS))).toEqual([]);
  });

  it('opens every page from a row in its section, gated by its Permission', () => {
    const rows = huvelaApp.nav.flatMap(section => navItems(section.items).filter(item => !item.children).map(item => [section.id, (item as { to?: string }).to, item.permission]));
    for (const row of WAVE_3_NAV) expect(rows, row[1]).toContainEqual(row);
  });

  it('disables every row whose page is still a placeholder, in every section', () => {
    const rows = fragments
      .filter(([module]) => WAVE_3_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => navItems(((fragment as ManifestFragment).navItems ?? []) as readonly NavItem[]))
      .filter(item => item.to);
    for (const row of rows) {
      const source = pageSource(row.to!);
      expect(source, `${row.id} (${row.to}) has no page`).not.toBeNull();
      expect(row.disabled === true, `${row.id} (${row.to})`).toBe((source ?? '').includes('placeholder.title'));
    }
  });
});

/**
 * Insights: the Permissions and the Roles they are suggested for, all declared by `insights` (the
 * `analytics` kernel declares none). Four-part codes join their last two parts with an underscore,
 * as above; the access kernel's break-glass exclusions read the same codes.
 */
const WAVE_4_PERMISSIONS: Record<string, readonly string[]> = {
  'huvela.insights.view': ['editor', 'admin', 'owner'],
  'huvela.insights.explore': ['editor', 'admin', 'owner'],
  'huvela.insights.views_share': ['editor', 'admin', 'owner'],
  'huvela.insights.workforce_view': ['editor', 'admin', 'owner'],
  'huvela.insights.export': ['editor', 'admin', 'owner'],
  'huvela.insights.alerts_manage': ['editor', 'admin', 'owner'],
  'huvela.insights.plans_manage': ['editor', 'admin', 'owner'],
  'huvela.insights.aggregate_guarded': ['editor', 'admin', 'owner'],
  'huvela.insights.aggregate_absence_health': ['editor', 'admin', 'owner'],
  'huvela.insights.diversity_view': ['admin', 'owner'],
  'huvela.insights.audit': ['admin', 'owner'],
  'huvela.insights.configure': ['admin', 'owner'],
};

/** Insights: every nav row, as section, route and Permission. */
const WAVE_4_NAV = [
  ['team', '/huvela/team/insights', 'huvela.team.use'],
  ['insights', '/huvela/insights', 'huvela.insights.view'],
  ['insights', '/huvela/insights/explore', 'huvela.insights.explore'],
  ['insights', '/huvela/insights/views', 'huvela.insights.explore'],
  ['insights', '/huvela/insights/catalogue', 'huvela.insights.view'],
  ['insights', '/huvela/insights/workforce', 'huvela.insights.workforce_view'],
  ['insights', '/huvela/insights/diversity', 'huvela.insights.diversity_view'],
  ['insights', '/huvela/insights/figures', 'huvela.insights.view'],
  ['insights', '/huvela/insights/alerts', 'huvela.insights.alerts_manage'],
  ['insights', '/huvela/insights/action-plans', 'huvela.insights.view'],
  ['governance', '/huvela/governance/insights-log', 'huvela.insights.audit'],
  ['settings', '/huvela/settings/insights', 'huvela.insights.configure'],
];

/** Insights: the pages that open from a landing or a cell, not from a row. */
const WAVE_4_PAGES = [
  'insights/boards/[code]', 'insights/views/[id]', 'insights/catalogue/[metric]', 'insights/results/[id]',
  'insights/alerts/[id]', 'insights/action-plans/[id]',
];

describe('the insights Manifest', () => {
  it('declares every Permission once, suggested to its Roles', () => {
    const codes = huvelaApp.permissions.map(permission => permission.code);
    for (const [code, roles] of Object.entries(WAVE_4_PERMISSIONS)) {
      expect(codes.filter(declaredCode => declaredCode === code), code).toHaveLength(1);
      for (const role of ['viewer', 'editor', 'admin', 'owner'] as const) {
        const suggested: readonly string[] = huvelaApp.suggestedRoles[role] ?? [];
        expect(suggested.includes(code), `${code} in ${role}`).toBe(roles.includes(role));
      }
    }
  });

  it('declares no other Permission in an insights fragment', () => {
    const declaredHere = fragments
      .filter(([module]) => WAVE_4_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => ((fragment as ManifestFragment).permissions ?? []).map(permission => permission.code as string));
    expect(declaredHere.filter(code => !(code in WAVE_4_PERMISSIONS))).toEqual([]);
  });

  it('opens every page from a row in its section, gated by its Permission', () => {
    const rows = huvelaApp.nav.flatMap(section => navItems(section.items).filter(item => !item.children).map(item => [section.id, (item as { to?: string }).to, item.permission]));
    for (const row of WAVE_4_NAV) expect(rows, row[1]).toContainEqual(row);
  });

  it('seeds the pages that open from a landing or a cell', () => {
    for (const page of WAVE_4_PAGES) expect(pageSource(`/huvela/${page}`), page).not.toBeNull();
  });

  it('disables every row whose page is still a placeholder, in every section', () => {
    const rows = fragments
      .filter(([module]) => WAVE_4_FRAGMENTS.has(module))
      .flatMap(([, fragment]) => navItems(((fragment as ManifestFragment).navItems ?? []) as readonly NavItem[]))
      .filter(item => item.to);
    for (const row of rows) {
      const source = pageSource(row.to!);
      expect(source, `${row.id} (${row.to}) has no page`).not.toBeNull();
      expect(row.disabled === true, `${row.id} (${row.to})`).toBe((source ?? '').includes('placeholder.title'));
    }
  });
});
