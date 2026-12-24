/**
 * The pure part of the profile editor: the capability catalogue joined with the Manifest, its
 * groups, search and selection, the coherence rule, presets and the dirty count. No Nuxt or Vue
 * runtime import; tested in `test/client/access-catalogue.test.ts`.
 *
 * The server knows every capability code with its owner and needs; the Manifest the client holds
 * (`useAppConfig().imansApps`) knows each Permission's label and group. A capability is shown by
 * its Manifest label under its Manifest group; one with no Manifest entry by its code under its
 * owner's group (or "Other").
 */
import type { DataClass } from './forms';

/** `GET /api/huvela/ui/access/catalogue`. */
export interface CatalogueResponse {
  readonly capabilities: readonly {
    readonly code: string;
    readonly owner: string | null;
    readonly readCapability: string | null;
    readonly dataClasses: readonly DataClass[];
    readonly grantOnly: boolean;
  }[];
  readonly presets: readonly ProfilePreset[];
}

/** A default profile at its current version, offered as a starting point. */
export interface ProfilePreset {
  readonly id: string;
  readonly key: string;
  readonly labelKey: string;
  readonly version: number;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
}

/** A Permission of the Manifest, as `useAppConfig().imansApps[n].permissions` holds it. */
export interface ManifestPermission {
  readonly code: string;
  readonly labelKey: string;
  readonly group: string;
}

/** One capability the editor offers. */
export interface Capability {
  readonly code: string;
  /** The Manifest label; null: shown by its code. */
  readonly labelKey: string | null;
  /** `<labelKey>_description`, when that copy exists. */
  readonly descriptionKey: string | null;
  /** The group it is listed under (`huvela.access.catalogue.groups.<group>`). */
  readonly group: string;
  /** The capability that reads what this one changes, declared or by its name. */
  readonly readCapability: string | null;
  /** The Data Classes it opens. */
  readonly dataClasses: readonly DataClass[];
  readonly grantOnly: boolean;
}

export interface CapabilityGroup {
  readonly id: string;
  readonly icon: string;
  readonly capabilities: readonly Capability[];
}

/** The group of a capability nobody declared a label or an owner group for. */
export const OTHER_GROUP = 'other';

export const groupLabelKey = (group: string) => `huvela.access.catalogue.groups.${group}`;

/** Lucide icons of the Manifest groups. */
const GROUP_ICONS: Readonly<Record<string, string>> = {
  'self': 'i-lucide-user-round',
  'team': 'i-lucide-users-round',
  'people': 'i-lucide-contact-round',
  'org': 'i-lucide-network',
  'administration': 'i-lucide-briefcase-business',
  'time': 'i-lucide-clock',
  'pay': 'i-lucide-wallet',
  'payroll': 'i-lucide-receipt-text',
  'compensation': 'i-lucide-banknote',
  'benefits': 'i-lucide-heart-handshake',
  'documents': 'i-lucide-file-text',
  'questionnaire': 'i-lucide-list-checks',
  'issuance': 'i-lucide-file-signature',
  'obligations': 'i-lucide-landmark',
  'journeys': 'i-lucide-route',
  'recruiting': 'i-lucide-user-search',
  'performance': 'i-lucide-gauge',
  'goals': 'i-lucide-target',
  'competencies': 'i-lucide-puzzle',
  'learning': 'i-lucide-graduation-cap',
  'career': 'i-lucide-trending-up',
  'succession': 'i-lucide-git-branch',
  'assessments': 'i-lucide-clipboard-check',
  'climate': 'i-lucide-thermometer',
  'recognition': 'i-lucide-award',
  'intranet': 'i-lucide-newspaper',
  'services': 'i-lucide-life-buoy',
  'safety': 'i-lucide-hard-hat',
  'occupational-health': 'i-lucide-stethoscope',
  'wellbeing': 'i-lucide-heart-pulse',
  'assets': 'i-lucide-package',
  'audience': 'i-lucide-filter',
  'insights': 'i-lucide-chart-column',
  'governance': 'i-lucide-scale',
  'import': 'i-lucide-upload',
  'settings': 'i-lucide-settings',
  [OTHER_GROUP]: 'i-lucide-shapes',
};

export const groupIcon = (group: string) => GROUP_ICONS[group] ?? GROUP_ICONS[OTHER_GROUP]!;

/** Verbs that read: a capability with another verb changes something and needs its resource's read code. */
const READ_VERBS = ['view', 'read', 'use'];

/** `huvela.<resource>.view` or `.read` of a code's resource, when the catalogue has it. */
function readByName(code: string, known: ReadonlySet<string>): string | null {
  const parts = code.split('.');
  const verb = parts[parts.length - 1];
  if (parts.length < 3 || verb === undefined || READ_VERBS.includes(verb)) return null;
  const resource = parts.slice(0, -1).join('.');
  for (const reader of READ_VERBS.slice(0, 2)) {
    const candidate = `${resource}.${reader}`;
    if (candidate !== code && known.has(candidate)) return candidate;
  }
  return null;
}

/**
 * The capabilities the editor offers: every code the server or the Manifest knows, each with its
 * Manifest label and group, its description when `hasKey` finds one, and what it needs (declared
 * by its owner, else the read code of its resource by name). Sorted by group (in the Manifest's
 * order, others after, "Other" last), then in the Manifest's order, then by code.
 */
export function buildCatalogue(response: CatalogueResponse, permissions: readonly ManifestPermission[], hasKey: (key: string) => boolean): Capability[] {
  const manifest = new Map(permissions.map((permission, index) => [permission.code, { ...permission, index }]));
  const server = new Map(response.capabilities.map(item => [item.code, item]));
  const codes = new Set([...manifest.keys(), ...server.keys()]);
  const groupOrder = [...new Set(permissions.map(permission => permission.group))];
  const order = (code: string) => manifest.get(code)?.index ?? Number.MAX_SAFE_INTEGER;
  const capabilities = [...codes].map((code): Capability => {
    const declared = manifest.get(code);
    const known = server.get(code);
    const ownerGroup = known?.owner && hasKey(groupLabelKey(known.owner)) ? known.owner : OTHER_GROUP;
    const labelKey = declared?.labelKey ?? null;
    return {
      code,
      labelKey,
      descriptionKey: labelKey && hasKey(`${labelKey}_description`) ? `${labelKey}_description` : null,
      group: declared?.group ?? ownerGroup,
      readCapability: known?.readCapability ?? readByName(code, codes),
      dataClasses: known?.dataClasses ?? [],
      grantOnly: known?.grantOnly ?? false,
    };
  });
  const rank = (group: string) => {
    if (group === OTHER_GROUP) return Number.MAX_SAFE_INTEGER;
    const index = groupOrder.indexOf(group);
    return index === -1 ? groupOrder.length : index;
  };
  return capabilities.sort((a, b) => rank(a.group) - rank(b.group)
    || a.group.localeCompare(b.group)
    || order(a.code) - order(b.code)
    || a.code.localeCompare(b.code));
}

/** The catalogue in its groups, in catalogue order. */
export function catalogueGroups(capabilities: readonly Capability[]): CapabilityGroup[] {
  const groups = new Map<string, Capability[]>();
  for (const capability of capabilities) {
    const list = groups.get(capability.group) ?? [];
    list.push(capability);
    groups.set(capability.group, list);
  }
  return [...groups].map(([id, items]) => ({ id, icon: groupIcon(id), capabilities: items }));
}

/** Whether a capability matches a search: its shown name or its code, any case. */
export function matchesSearch(capability: Capability, search: string, name: (capability: Capability) => string): boolean {
  const term = search.trim().toLocaleLowerCase();
  if (term === '') return true;
  return name(capability).toLocaleLowerCase().includes(term) || capability.code.toLowerCase().includes(term);
}

/** What the picker shows of a group: the capabilities matching the search and, when asked, only the selected ones. */
export function visibleCapabilities(
  group: CapabilityGroup,
  filter: { search: string; onlySelected: boolean; selected: ReadonlySet<string>; name: (capability: Capability) => string },
): Capability[] {
  return group.capabilities.filter(capability => (!filter.onlySelected || filter.selected.has(capability.code)) && matchesSearch(capability, filter.search, filter.name));
}

/** The tri-state of a group's checkbox: Nuxt UI's model value for "some" is `'indeterminate'`. */
export function groupState(codes: readonly string[], selected: ReadonlySet<string>): boolean | 'indeterminate' {
  const count = codes.filter(code => selected.has(code)).length;
  if (count === 0) return false;
  return count === codes.length ? true : 'indeterminate';
}

/** The selection with `codes` added (`on`) or removed, in a stable order. */
export function toggleCodes(selection: readonly string[], codes: readonly string[], on: boolean): string[] {
  if (on) return [...new Set([...selection, ...codes])];
  const removed = new Set(codes);
  return selection.filter(code => !removed.has(code));
}

/** The groups that hold something of `selection`, the ones the picker opens first. */
export function groupsHolding(groups: readonly CapabilityGroup[], selection: readonly string[]): string[] {
  const selected = new Set(selection);
  return groups.filter(group => group.capabilities.some(capability => selected.has(capability.code))).map(group => group.id);
}

/** What a profile version holds, as the editor edits it. */
export interface ProfileSelection {
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
}

/**
 * An inconsistent pick and its one-click fix: a capability that changes something without the
 * capability that reads it (`needs_read`), or a capability without a Data Class it opens
 * (`needs_class`).
 */
export type CoherenceIssue
  = | { readonly kind: 'needs_read'; readonly code: string; readonly fix: { readonly capability: string } }
    | { readonly kind: 'needs_class'; readonly code: string; readonly fix: { readonly dataClass: DataClass } };

/**
 * The inconsistent picks of a selection, in catalogue order. It only advises: saving stays allowed,
 * because the server decides every read.
 */
export function coherence(selection: ProfileSelection, catalogue: readonly Capability[]): CoherenceIssue[] {
  const capabilities = new Set(selection.capabilities);
  const classes = new Set(selection.dataClasses);
  const issues: CoherenceIssue[] = [];
  for (const capability of catalogue) {
    if (!capabilities.has(capability.code)) continue;
    if (capability.readCapability && !capabilities.has(capability.readCapability)) {
      issues.push({ kind: 'needs_read', code: capability.code, fix: { capability: capability.readCapability } });
    }
    for (const dataClass of capability.dataClasses) {
      if (!classes.has(dataClass)) issues.push({ kind: 'needs_class', code: capability.code, fix: { dataClass } });
    }
  }
  return issues;
}

/** The selection with the fixes of `issues` applied. */
export function applyFixes<S extends ProfileSelection>(selection: S, issues: readonly CoherenceIssue[]): S {
  const capabilities = [...selection.capabilities];
  const dataClasses = [...selection.dataClasses];
  for (const issue of issues) {
    if (issue.kind === 'needs_read' && !capabilities.includes(issue.fix.capability)) capabilities.push(issue.fix.capability);
    if (issue.kind === 'needs_class' && !dataClasses.includes(issue.fix.dataClass)) dataClasses.push(issue.fix.dataClass);
  }
  return { ...selection, capabilities, dataClasses };
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;

/** Whether two selections hold the same capabilities and Data Classes. */
export function sameSelection(a: ProfileSelection, b: ProfileSelection): boolean {
  return sameSet(a.capabilities, b.capabilities) && sameSet(a.dataClasses, b.dataClasses);
}

/**
 * Whether applying a preset throws away picks made by hand, and so must ask first: never on an
 * empty selection or one equal to the preset; when editing, any other selection; when creating,
 * only a selection that differs from the last preset applied.
 */
export function presetReplacesPicks(input: { mode: 'create' | 'edit'; current: ProfileSelection; preset: ProfileSelection; lastPreset: ProfileSelection | null }): boolean {
  const { current, preset, lastPreset } = input;
  if (current.capabilities.length === 0 && current.dataClasses.length === 0) return false;
  if (sameSelection(current, preset)) return false;
  if (input.mode === 'edit') return true;
  return lastPreset === null || !sameSelection(current, lastPreset);
}

/** The editor's state. */
export interface ProfileDraft extends ProfileSelection {
  readonly name: string;
  readonly description: string;
  readonly note: string;
}

/**
 * Every difference from the saved profile, one by one: the name, the description, each capability
 * and Data Class added or removed. The note says why; alone it changes nothing.
 */
export function profileChangeCount(state: ProfileDraft, saved: ProfileDraft): number {
  const symmetric = (a: readonly string[], b: readonly string[]) => a.filter(item => !b.includes(item)).length + b.filter(item => !a.includes(item)).length;
  return Number(state.name.trim() !== saved.name.trim())
    + Number(state.description.trim() !== saved.description.trim())
    + symmetric(state.capabilities, saved.capabilities)
    + symmetric(state.dataClasses, saved.dataClasses);
}

/** The first name of a copy no profile takes: "<name> (copy)", then "<name> (copy 2)" and on. */
export function copyName(name: string, taken: ReadonlySet<string>, format: (name: string, n: number | undefined) => string): string {
  const first = format(name, undefined);
  if (!taken.has(first)) return first;
  for (let n = 2; ; n += 1) {
    const next = format(name, n);
    if (!taken.has(next)) return next;
  }
}
