/**
 * The pure part of the access settings pages: the catalogue joined with the Manifest, its groups
 * and copy, search and selection, the coherence rule and its fixes, presets, the dirty count, copy
 * names, and the Grants list's URL state.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../huvela.app';
import {
  type Capability, type CatalogueResponse, OTHER_GROUP, applyFixes, buildCatalogue, catalogueGroups, coherence, copyName, groupIcon, groupLabelKey, groupState, groupsHolding,
  presetReplacesPicks, profileChangeCount, toggleCodes, visibleCapabilities,
} from '../../app/kernel/access/catalogue';
import { DEFAULT_PROFILE_KEYS } from '../../app/kernel/access/forms';
import {
  EMPTY_GRANT_FILTERS, activeFilterCount, areaName, grantDays, grantListFromQuery, grantListQuery, grantSearchParams, narrowed, profileMatches,
} from '../../app/kernel/access/grant-list';

const LOCALES = ['en', 'pt-br', 'es'] as const;
const copy = Object.fromEntries(LOCALES.map(locale => [locale, JSON.parse(readFileSync(new URL(`../../i18n/locales/${locale}/access.json`, import.meta.url), 'utf8')) as unknown]));

function lookup(tree: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);
}
const hasKey = (key: string) => typeof lookup(copy.en, key) === 'string';

const permissions = huvelaApp.permissions.map(permission => ({ code: String(permission.code), labelKey: permission.labelKey, group: permission.group }));

const response = (capabilities: CatalogueResponse['capabilities'] = []): CatalogueResponse => ({ capabilities, presets: [] });
const known = (code: string, extra: Partial<CatalogueResponse['capabilities'][number]> = {}) => ({ code, owner: null, readCapability: null, dataClasses: [], grantOnly: false, ...extra });

describe('the catalogue joined with the Manifest', () => {
  const catalogue = buildCatalogue(response([
    known('huvela.compensation.read', { owner: 'access', dataClasses: ['compensation'] }),
    known('huvela.people.merge', { grantOnly: true }),
    known('huvela.sample.approve', { owner: 'people', readCapability: 'huvela.sample.inspect' }),
    known('huvela.sample.unlisted', { owner: 'time-off' }),
  ]), permissions, hasKey);
  const entry = (code: string) => catalogue.find(item => item.code === code);

  it('shows every Manifest Permission by its label under its group, and a code with none under its owner\'s group or Other', () => {
    for (const permission of permissions) {
      expect(entry(permission.code), permission.code).toMatchObject({ labelKey: permission.labelKey, group: permission.group });
    }
    expect(entry('huvela.compensation.read')).toMatchObject({ dataClasses: ['compensation'] });
    expect(entry('huvela.people.merge')).toMatchObject({ grantOnly: true });
    expect(entry('huvela.sample.approve')).toMatchObject({ labelKey: null, group: 'people' });
    // `time-off` names no group of the catalogue's copy.
    expect(entry('huvela.sample.unlisted')).toMatchObject({ labelKey: null, group: OTHER_GROUP });
  });

  it('knows a change\'s read capability from its owner, else by its resource\'s name', () => {
    expect(entry('huvela.sample.approve')?.readCapability).toBe('huvela.sample.inspect');
    expect(entry('huvela.access.manage')?.readCapability).toBe('huvela.access.view');
    expect(entry('huvela.access.view')?.readCapability).toBeNull();
    expect(entry('huvela.self.use')?.readCapability).toBeNull();
  });

  it('groups in the Manifest\'s order, Other last, and a description only when its copy exists', () => {
    const groups = catalogueGroups(catalogue);
    const order = [...new Set(permissions.map(permission => permission.group))];
    expect(groups.map(group => group.id)).toEqual([...order, OTHER_GROUP]);
    expect(groups.reduce((count, group) => count + group.capabilities.length, 0)).toBe(catalogue.length);
    const described = buildCatalogue(response(), [{ code: 'huvela.x.view', labelKey: 'huvela.x.label', group: 'people' }], key => key === 'huvela.x.label_description');
    expect(described[0]).toMatchObject({ descriptionKey: 'huvela.x.label_description' });
    expect(buildCatalogue(response(), [{ code: 'huvela.x.view', labelKey: 'huvela.x.label', group: 'people' }], () => false)[0]).toMatchObject({ descriptionKey: null });
  });

  it('has a name and an icon for every group in the three locales, and a description for every default profile', () => {
    const groups = [...new Set(permissions.map(permission => permission.group)), OTHER_GROUP];
    for (const locale of LOCALES) {
      for (const group of groups) expect(typeof lookup(copy[locale], groupLabelKey(group)), `${locale} ${group}`).toBe('string');
      for (const key of DEFAULT_PROFILE_KEYS) expect(typeof lookup(copy[locale], `huvela.access.profiles.defaults.${key}_description`), `${locale} ${key}`).toBe('string');
    }
    for (const group of groups.filter(group => group !== OTHER_GROUP)) expect(groupIcon(group), group).not.toBe(groupIcon(OTHER_GROUP));
  });
});

const cap = (code: string, extra: Partial<Capability> = {}): Capability => ({
  code, labelKey: null, descriptionKey: null, group: 'people', readCapability: null, dataClasses: [], grantOnly: false, ...extra,
});

describe('search and selection', () => {
  const people = { id: 'people', icon: 'i-lucide-users', capabilities: [cap('huvela.people.view'), cap('huvela.people.manage'), cap('huvela.people.export')] };
  const names: Record<string, string> = { 'huvela.people.view': 'View people', 'huvela.people.manage': 'Change people', 'huvela.people.export': 'Export people' };
  const name = (capability: Capability) => names[capability.code] ?? capability.code;
  const visible = (search: string, onlySelected = false, selected: readonly string[] = []) =>
    visibleCapabilities(people, { search, onlySelected, selected: new Set(selected), name }).map(item => item.code);

  it('matches the shown name and the code, any case', () => {
    expect(visible('CHANGE')).toEqual(['huvela.people.manage']);
    expect(visible('people.exp')).toEqual(['huvela.people.export']);
    expect(visible('  ')).toHaveLength(3);
    expect(visible('nothing')).toEqual([]);
    expect(visible('', true, ['huvela.people.view'])).toEqual(['huvela.people.view']);
    expect(visible('change', true, ['huvela.people.view'])).toEqual([]);
  });

  it('gives a group checkbox three states, and toggles a group or a code', () => {
    const codes = people.capabilities.map(item => item.code);
    expect(groupState(codes, new Set())).toBe(false);
    expect(groupState(codes, new Set(['huvela.people.view']))).toBe('indeterminate');
    expect(groupState(codes, new Set(codes))).toBe(true);
    expect(toggleCodes(['huvela.org.view'], codes, true)).toEqual(['huvela.org.view', ...codes]);
    expect(toggleCodes(['huvela.org.view', ...codes], codes, false)).toEqual(['huvela.org.view']);
    expect(toggleCodes(['huvela.people.view'], ['huvela.people.view'], true)).toEqual(['huvela.people.view']);
    expect(groupsHolding([people, { id: 'org', icon: '', capabilities: [cap('huvela.org.view', { group: 'org' })] }], ['huvela.people.export'])).toEqual(['people']);
  });
});

describe('the coherence rule', () => {
  const catalogue = [
    cap('huvela.org.view'),
    cap('huvela.org.manage', { readCapability: 'huvela.org.view' }),
    cap('huvela.compensation.read', { dataClasses: ['compensation'] }),
    cap('huvela.protected.manage', { readCapability: 'huvela.protected.read', dataClasses: ['protected'] }),
    cap('huvela.protected.read', { dataClasses: ['protected'] }),
  ];

  it('names a change without its read capability and a capability without the Data Class it opens, with the fix', () => {
    const selection = { capabilities: ['huvela.org.manage', 'huvela.compensation.read', 'huvela.protected.manage'], dataClasses: ['directory' as const] };
    expect(coherence(selection, catalogue)).toEqual([
      { kind: 'needs_read', code: 'huvela.org.manage', fix: { capability: 'huvela.org.view' } },
      { kind: 'needs_class', code: 'huvela.compensation.read', fix: { dataClass: 'compensation' } },
      { kind: 'needs_read', code: 'huvela.protected.manage', fix: { capability: 'huvela.protected.read' } },
      { kind: 'needs_class', code: 'huvela.protected.manage', fix: { dataClass: 'protected' } },
    ]);
  });

  it('is satisfied once every fix is applied; one fix fixes its own pick', () => {
    const selection = { capabilities: ['huvela.org.manage', 'huvela.compensation.read'], dataClasses: [] as never[], note: 'kept' };
    const issues = coherence(selection, catalogue);
    const fixedOne = applyFixes(selection, [issues[0]!]);
    expect(fixedOne.capabilities).toEqual(['huvela.org.manage', 'huvela.compensation.read', 'huvela.org.view']);
    expect(coherence(fixedOne, catalogue)).toHaveLength(1);
    const fixed = applyFixes(selection, issues);
    expect(fixed).toMatchObject({ note: 'kept', dataClasses: ['compensation'] });
    expect(coherence(fixed, catalogue)).toEqual([]);
    // A pick the catalogue does not know, or a capability not selected, raises nothing.
    expect(coherence({ capabilities: ['huvela.unknown.manage'], dataClasses: [] }, catalogue)).toEqual([]);
  });
});

describe('presets, the dirty count and copy names', () => {
  const hr = { capabilities: ['huvela.people.view', 'huvela.people.manage'], dataClasses: ['directory' as const] };
  const payroll = { capabilities: ['huvela.people.view', 'huvela.compensation.read'], dataClasses: ['compensation' as const] };
  const none = { capabilities: [], dataClasses: [] };

  it('asks before a preset replaces picks made by hand', () => {
    expect(presetReplacesPicks({ mode: 'create', current: none, preset: hr, lastPreset: null })).toBe(false);
    expect(presetReplacesPicks({ mode: 'create', current: hr, preset: payroll, lastPreset: hr })).toBe(false);
    expect(presetReplacesPicks({ mode: 'create', current: { ...hr, capabilities: ['huvela.people.view'] }, preset: payroll, lastPreset: hr })).toBe(true);
    expect(presetReplacesPicks({ mode: 'create', current: hr, preset: payroll, lastPreset: null })).toBe(true);
    expect(presetReplacesPicks({ mode: 'edit', current: hr, preset: payroll, lastPreset: hr })).toBe(true);
    expect(presetReplacesPicks({ mode: 'edit', current: { capabilities: [...hr.capabilities].reverse(), dataClasses: hr.dataClasses }, preset: hr, lastPreset: null })).toBe(false);
  });

  it('counts each change, each capability and Data Class added or removed; a note alone is none', () => {
    const saved = { name: 'Benefits', description: '', note: '', ...hr };
    expect(profileChangeCount(saved, saved)).toBe(0);
    expect(profileChangeCount({ ...saved, name: ' Benefits ' }, saved)).toBe(0);
    expect(profileChangeCount({ ...saved, note: 'Why' }, saved)).toBe(0);
    expect(profileChangeCount({ ...saved, name: 'Benefits desk', note: 'Why', ...payroll }, saved)).toBe(1 + 2 + 2);
  });

  it('names a copy with the first free number', () => {
    const format = (name: string, n: number | undefined) => (n === undefined ? `${name} (copy)` : `${name} (copy ${n})`);
    expect(copyName('HR', new Set(['HR']), format)).toBe('HR (copy)');
    expect(copyName('HR', new Set(['HR', 'HR (copy)', 'HR (copy 2)']), format)).toBe('HR (copy 3)');
  });
});

describe('the Grants list\'s URL', () => {
  it('reads the search, filters and page from the query, dropping what it does not know', () => {
    const state = grantListFromQuery({ q: 'ana', state: 'ended', profile: 'p-1', kind: 'temporary', entity: 'le-1', page: '3', size: '50' });
    expect(state).toEqual({ q: 'ana', filters: { state: 'ended', profileId: 'p-1', kind: 'temporary', legalEntityId: 'le-1' }, page: 3, pageSize: 50 });
    expect(grantListQuery(state)).toEqual({ q: 'ana', state: 'ended', profile: 'p-1', kind: 'temporary', entity: 'le-1', page: '3', size: '50' });
    expect(grantListFromQuery({ state: 'odd', kind: 'odd', page: '-2', size: '7' })).toEqual({ q: '', filters: EMPTY_GRANT_FILTERS, page: 1, pageSize: 25 });
    expect(grantListQuery(grantListFromQuery({}))).toEqual({});
  });

  it('counts the filters that narrow the list, and sends the profiles the search names', () => {
    const plain = grantListFromQuery({});
    expect(activeFilterCount(plain.filters)).toBe(0);
    expect(narrowed(plain)).toBe(false);
    expect(activeFilterCount({ ...plain.filters, state: 'all', kind: 'standard' })).toBe(2);
    expect(narrowed({ ...plain, q: 'x' })).toBe(true);
    const profiles = [{ id: 'a', name: 'Generalista de RH' }, { id: 'b', name: 'Recrutador' }];
    expect(profileMatches(profiles, 'rh', profile => profile.name)).toEqual(['a']);
    expect(profileMatches(profiles, ' ', profile => profile.name)).toEqual([]);
    expect(grantSearchParams({ ...plain, q: ' rh ' }, ['a', 'c'])).toEqual({
      q: 'rh', profileMatches: 'a,c', state: 'current', profileId: undefined, kind: undefined, legalEntityId: undefined, page: 1, pageSize: 25,
    });
  });

  it('shows a Grant\'s days as given, and break-glass by the hour', () => {
    expect(grantDays({ kind: 'standard', startsAt: '2026-11-02T00:00:00.000Z', endsAt: '2026-12-01T00:00:00.000Z' })).toEqual({ from: '2026-11-02', until: '2026-11-30' });
    expect(grantDays({ kind: 'standard', startsAt: '2026-11-02T00:00:00.000Z', endsAt: null })).toEqual({ from: '2026-11-02', until: null });
    expect(grantDays({ kind: 'break_glass', startsAt: '2026-11-02T10:00:00.000Z', endsAt: '2026-11-02T14:00:00.000Z' })).toBeNull();
  });
});

describe('the area that issued a Grant', () => {
  it('is named as the catalogue names its group, in every locale, and by its code when no group names it', () => {
    for (const locale of LOCALES) {
      const t = (key: string) => String(lookup(copy[locale], key));
      const te = (key: string) => typeof lookup(copy[locale], key) === 'string';
      expect(areaName('compensation', t, te)).toBe(lookup(copy[locale], 'huvela.access.catalogue.groups.compensation'));
      expect(areaName('sample', t, te)).toBe('sample');
    }
  });
});
