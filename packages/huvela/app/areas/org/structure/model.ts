/**
 * The pure part of the structure screens: what the routes under `/api/huvela/ui/org/` answer
 * (client code never imports server types, ADR 0010), how the unit tree becomes visible rows with
 * search and expansion, what changed between two versions, the form states and their route input,
 * the client schemas of the same shape as the routes', and the allocation total. No Nuxt or Vue
 * runtime import; tested in `test/client/org-structure.test.ts`.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Responses

export type VersionKind = 'change' | 'correction';

/** `GET /api/huvela/ui/org/units` (one node). */
export interface UnitNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly typeCode: string;
  readonly legalEntityId: string | null;
  readonly legalEntityName: string | null;
  readonly defaultCostCentreId: string | null;
  readonly defaultCostCentreCode: string | null;
  readonly defaultCostCentreName: string | null;
  readonly openedOn: string;
  readonly closedOn: string | null;
  readonly depth: number;
  readonly childCount: number;
  readonly nextChangeOn: string | null;
  readonly version: number;
}

export interface UpcomingChange {
  readonly unitId: string;
  readonly name: string;
  readonly on: string;
  readonly kind: 'opens' | 'changes' | 'closes';
}

/** What happens to the tree on one date: how many units open, change or close. */
export interface TreeChange {
  readonly on: string;
  readonly opens: number;
  readonly changes: number;
  readonly closes: number;
}

/** `GET /api/huvela/ui/org/units`. */
export interface UnitTree {
  readonly on: string;
  readonly units: readonly UnitNode[];
  readonly upcoming: readonly UpcomingChange[];
  /** Every date the tree changes on, past and future, earliest first: the ticks of the "as of" control. */
  readonly changes: readonly TreeChange[];
}

export interface UnitVersion {
  readonly name: string;
  readonly parentId: string | null;
  readonly typeCode: string;
  readonly defaultCostCentreId: string | null;
  readonly legalEntityId: string | null;
}

export interface UnitHistoryRow extends UnitVersion {
  readonly from: string;
  readonly to: string | null;
  readonly parentName: string | null;
  readonly defaultCostCentreCode: string | null;
  readonly legalEntityName: string | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

/** `GET /api/huvela/ui/org/units/[id]`. */
export interface UnitDetail {
  readonly id: string;
  readonly on: string;
  readonly openedOn: string;
  readonly closedOn: string | null;
  readonly version: number;
  readonly node: UnitNode | null;
  readonly path: readonly { readonly id: string; readonly name: string }[];
  readonly children: readonly { readonly id: string; readonly name: string }[];
  readonly history: readonly UnitHistoryRow[];
}

export type PackAttributes = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

export type RequirementStrength = 'required' | 'preferred';

export interface RequirementLine {
  readonly name: string;
  readonly level: string | null;
  readonly strength: RequirementStrength;
}

/** The structured requirements of a job description. */
export interface JobRequirements {
  readonly education: { readonly code: string; readonly strength: RequirementStrength } | null;
  readonly experienceMonths: { readonly months: number; readonly strength: RequirementStrength } | null;
  readonly certifications: readonly RequirementLine[];
  readonly licences: readonly RequirementLine[];
  readonly languages: readonly RequirementLine[];
}

export interface JobVersion {
  readonly title: string;
  readonly description: string | null;
  readonly usableAsFunction: boolean;
  /** The Job Family and Job Level, both optional. */
  readonly familyId: string | null;
  readonly levelId: string | null;
  readonly summary: string | null;
  readonly responsibilities: readonly string[];
  readonly requirements: JobRequirements | null;
  readonly workingConditions: string | null;
  readonly packData: PackAttributes;
  /** Whether the Organization shows the Job to its people in the career catalogue. */
  readonly internallyVisible: boolean;
}

export type CareerTrack = 'individual_contributor' | 'management' | 'executive';
export const CAREER_TRACKS: readonly CareerTrack[] = ['individual_contributor', 'management', 'executive'];

/** `GET /api/huvela/ui/org/job-families` (one item). */
export interface JobFamilyRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly parentId: string | null;
  readonly parentName: string | null;
  readonly isGroup: boolean;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
  readonly active: boolean;
  readonly jobCount: number;
  readonly version: number;
}

/** `GET /api/huvela/ui/org/job-levels` (one item). */
export interface JobLevelRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly track: CareerTrack;
  readonly rankInTrack: number;
  readonly comparableRank: number | null;
  readonly scopeText: string | null;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
  readonly active: boolean;
  readonly jobCount: number;
  readonly rankLocked: boolean;
  readonly version: number;
}

/** `GET /api/huvela/ui/org/jobs/[id]/architecture`. */
export interface JobArchitectureView {
  readonly jobId: string;
  readonly on: string;
  readonly state: 'known' | 'unknown';
  readonly family: { readonly id: string; readonly code: string; readonly name: string; readonly group: { readonly id: string; readonly name: string } | null } | null;
  readonly level: { readonly id: string; readonly code: string; readonly name: string; readonly track: CareerTrack; readonly rankInTrack: number; readonly comparableRank: number | null } | null;
  readonly typicalNext: readonly { readonly jobId: string; readonly code: string; readonly title: string; readonly levelName: string; readonly kind: 'next_rank' | 'management' }[];
}

/** A select's value for "none" (a select item cannot have an empty value). */
export const NONE = 'none';

/** `GET /api/huvela/ui/org/jobs` (one item). */
export interface JobRow extends JobVersion {
  readonly id: string;
  readonly code: string;
  readonly legalEntityId: string | null;
  readonly legalEntityName: string | null;
  readonly deactivatedOn: string | null;
  readonly active: boolean;
  readonly on: string;
  readonly from: string;
  readonly to: string | null;
  readonly nextChangeOn: string | null;
  readonly version: number;
}

export interface JobHistoryRow extends JobVersion {
  readonly from: string;
  readonly to: string | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

/** `GET /api/huvela/ui/org/jobs/[id]`. */
export interface JobDetail {
  readonly id: string;
  readonly code: string;
  readonly legalEntityId: string | null;
  readonly legalEntityName: string | null;
  readonly deactivatedOn: string | null;
  readonly version: number;
  readonly on: string;
  readonly current: JobRow | null;
  readonly knownFrom: string | null;
  readonly history: readonly JobHistoryRow[];
}

export interface AttributeField {
  readonly key: string;
  readonly labelKey: string;
  readonly type: 'text' | 'boolean' | 'code';
  readonly dataset?: string;
  readonly required?: boolean;
}

/** `GET /api/huvela/ui/org/job-attributes`. */
export interface JobAttributeSchemas {
  readonly on: string;
  readonly packs: readonly {
    readonly pack: string;
    readonly legalEntities: readonly { readonly id: string; readonly name: string }[];
    readonly schema: { readonly version: string; readonly fields: readonly AttributeField[] };
  }[];
}

/** `GET /api/huvela/ui/org/cost-centres` (one item). */
export interface CostCentreRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly parentCode: string | null;
  readonly legalEntityId: string | null;
  readonly legalEntityName: string | null;
  readonly activeFrom: string;
  readonly activeUntil: string | null;
  readonly active: boolean;
  readonly version: number;
}

/** `GET /api/huvela/ui/org/choices`. */
export interface OrgChoices {
  readonly on: string;
  readonly units: readonly { readonly id: string; readonly parentId: string | null; readonly name: string; readonly depth: number; readonly legalEntityId: string | null }[];
  readonly jobs: readonly { readonly id: string; readonly code: string; readonly title: string; readonly usableAsFunction: boolean; readonly legalEntityId: string | null }[];
  readonly costCentres: readonly { readonly id: string; readonly code: string; readonly name: string; readonly legalEntityId: string | null }[];
}

// ---------------------------------------------------------------------------------------------
// The tree as rows

export interface TreeRow {
  readonly node: UnitNode;
  readonly expanded: boolean;
  /** The row's own name matches the search. */
  readonly match: boolean;
}

/** The units open on the first two levels, the way the page opens. */
export function initiallyExpanded(units: readonly UnitNode[]): Set<string> {
  return new Set(units.filter(unit => unit.depth < 2 && unit.childCount > 0).map(unit => unit.id));
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** A unit's ancestors in the tree read, root first. */
export function ancestorsOf(units: readonly UnitNode[], id: string): string[] {
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const found: string[] = [];
  let parent = byId.get(id)?.parentId ?? null;
  while (parent !== null && byId.has(parent) && found.length < units.length) {
    found.unshift(parent);
    parent = byId.get(parent)?.parentId ?? null;
  }
  return found;
}

/**
 * The rows to show, in tree order. Without a search, a unit shows when every ancestor is expanded.
 * With one, the units whose name matches (accents and case ignored) show with their ancestors,
 * which open to reveal them.
 */
export function visibleRows(units: readonly UnitNode[], expanded: ReadonlySet<string>, search: string): TreeRow[] {
  const query = fold(search.trim());
  if (query !== '') {
    const matches = new Set(units.filter(unit => fold(unit.name).includes(query)).map(unit => unit.id));
    const shown = new Set<string>(matches);
    for (const id of matches) for (const ancestor of ancestorsOf(units, id)) shown.add(ancestor);
    return units
      .filter(unit => shown.has(unit.id))
      .map(unit => ({ node: unit, expanded: units.some(other => other.parentId === unit.id && shown.has(other.id)), match: matches.has(unit.id) }));
  }
  const rows: TreeRow[] = [];
  const hidden = new Set<string>();
  for (const unit of units) {
    if (unit.parentId !== null && (hidden.has(unit.parentId) || !expanded.has(unit.parentId))) {
      hidden.add(unit.id);
      continue;
    }
    rows.push({ node: unit, expanded: expanded.has(unit.id), match: false });
  }
  return rows;
}

/** A unit and everything under it in the tree read: what a parent picker greys out. */
export function subtreeOf(units: readonly { id: string; parentId: string | null }[], id: string | null): string[] {
  if (id === null) return [];
  const found = [id];
  for (let index = 0; index < found.length; index += 1) {
    for (const unit of units) if (unit.parentId === found[index]) found.push(unit.id);
  }
  return found;
}

/** A tree option, the shape `ImansTreeSelect` takes. */
export interface TreeOption {
  value: string;
  label: string;
  children?: TreeOption[];
}

/** The picker's nested options from a depth-first list of units. */
export function treeOptions(units: readonly { id: string; parentId: string | null; name: string }[]): TreeOption[] {
  const byParent = new Map<string | null, { id: string; name: string }[]>();
  const ids = new Set(units.map(unit => unit.id));
  for (const unit of units) {
    const parent = unit.parentId !== null && ids.has(unit.parentId) ? unit.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), unit]);
  }
  const build = (parent: string | null): TreeOption[] => (byParent.get(parent) ?? []).map((unit) => {
    const children = build(unit.id);
    return children.length > 0 ? { value: unit.id, label: unit.name, children } : { value: unit.id, label: unit.name };
  });
  return build(null);
}

// ---------------------------------------------------------------------------------------------
// History

export type UnitField = 'name' | 'parent' | 'type' | 'costCentre' | 'legalEntity';
export type JobField = 'title' | 'description' | 'function' | 'visibility' | 'attributes' | 'architecture' | 'job_description';

/** What a unit version changed from the one before it; everything for the first. */
export function unitChanges(previous: UnitVersion | null, next: UnitVersion): UnitField[] {
  if (previous === null) return [];
  const changed: UnitField[] = [];
  if (previous.name !== next.name) changed.push('name');
  if (previous.parentId !== next.parentId) changed.push('parent');
  if (previous.typeCode !== next.typeCode) changed.push('type');
  if (previous.defaultCostCentreId !== next.defaultCostCentreId) changed.push('costCentre');
  if (previous.legalEntityId !== next.legalEntityId) changed.push('legalEntity');
  return changed;
}

/** What a Job version changed from the one before it. */
export function jobChanges(previous: JobVersion | null, next: JobVersion): JobField[] {
  if (previous === null) return [];
  const changed: JobField[] = [];
  if (previous.title !== next.title) changed.push('title');
  if ((previous.description ?? '') !== (next.description ?? '')) changed.push('description');
  if (previous.usableAsFunction !== next.usableAsFunction) changed.push('function');
  if (previous.internallyVisible !== next.internallyVisible) changed.push('visibility');
  if (JSON.stringify(previous.packData) !== JSON.stringify(next.packData)) changed.push('attributes');
  if ((previous.familyId ?? null) !== (next.familyId ?? null) || (previous.levelId ?? null) !== (next.levelId ?? null)) changed.push('architecture');
  const description = (version: JobVersion) => JSON.stringify([
    version.summary ?? null, version.responsibilities ?? [], version.requirements ?? null, version.workingConditions ?? null,
  ]);
  if (description(previous) !== description(next)) changed.push('job_description');
  return changed;
}

// ---------------------------------------------------------------------------------------------
// Forms

const versionKind = (kind: string): VersionKind => (kind === 'correction' ? 'correction' : 'change');

const requiredText = (max: number) => z.string().trim().min(1).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export interface UnitFormState {
  name: string;
  parentId: string | null;
  typeCode: string;
  defaultCostCentreId: string;
  legalEntityId: string;
  validFrom: string;
  /** `change` or `correction`; a string because a radio group binds one. */
  kind: string;
  reason: string;
}

export const unitSchema = z.object({
  name: requiredText(200),
  parentId: z.string().nullable(),
  typeCode: requiredText(64),
  defaultCostCentreId: z.string(),
  legalEntityId: z.string(),
  validFrom: date,
  kind: z.string(),
  reason: z.string().max(500),
}).refine(state => state.kind === 'change' || state.reason.trim() !== '', { path: ['reason'], message: 'required' });

/** A new unit under `parentId`, or the next version of a unit as read on `on`. */
export function unitFormState(unit: UnitNode | null, options: { on: string; parentId?: string | null }): UnitFormState {
  return {
    name: unit?.name ?? '',
    parentId: unit ? unit.parentId : options.parentId ?? null,
    typeCode: unit?.typeCode ?? '',
    defaultCostCentreId: unit?.defaultCostCentreId ?? '',
    legalEntityId: unit?.legalEntityId ?? '',
    validFrom: options.on,
    kind: 'change',
    reason: '',
  };
}

/** The route input of a unit form. */
export function unitInput(state: UnitFormState) {
  return {
    name: state.name.trim(),
    parentId: state.parentId,
    typeCode: state.typeCode,
    defaultCostCentreId: state.defaultCostCentreId || null,
    legalEntityId: state.legalEntityId || null,
    validFrom: state.validFrom,
    kind: versionKind(state.kind),
    reason: state.reason.trim() || null,
  };
}

/** One requirement line as a form edits it. */
export interface RequirementLineState {
  name: string;
  level: string;
  strength: RequirementStrength;
}

export interface JobFormState {
  code: string;
  title: string;
  description: string;
  usableAsFunction: boolean;
  internallyVisible: boolean;
  legalEntityId: string;
  familyId: string;
  levelId: string;
  summary: string;
  /** One responsibility per line. */
  responsibilities: string;
  educationCode: string;
  educationStrength: RequirementStrength;
  experienceMonths: string;
  experienceStrength: RequirementStrength;
  certifications: RequirementLineState[];
  licences: RequirementLineState[];
  languages: RequirementLineState[];
  workingConditions: string;
  packData: Record<string, Record<string, unknown>>;
  validFrom: string;
  /** `change` or `correction`. */
  kind: string;
  reason: string;
}

const strength = z.enum(['required', 'preferred']);
const requirementLines = z.array(z.object({ name: z.string().max(200), level: z.string().max(60), strength })).max(30);

export const jobSchema = z.object({
  code: requiredText(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  title: requiredText(200),
  description: z.string().max(2000),
  usableAsFunction: z.boolean(),
  internallyVisible: z.boolean(),
  legalEntityId: z.string(),
  familyId: z.string(),
  levelId: z.string(),
  summary: z.string().max(2000),
  responsibilities: z.string().max(15000),
  educationCode: z.string(),
  educationStrength: strength,
  experienceMonths: z.union([z.literal(''), z.string().regex(/^\d{1,3}$/)]),
  experienceStrength: strength,
  certifications: requirementLines,
  licences: requirementLines,
  languages: requirementLines,
  workingConditions: z.string().max(2000),
  packData: z.record(z.string(), z.record(z.string(), z.unknown())),
  validFrom: date,
  kind: z.string(),
  reason: z.string().max(500),
}).refine(state => state.kind === 'change' || state.reason.trim() !== '', { path: ['reason'], message: 'required' });

const linesState = (lines: readonly RequirementLine[] | undefined): RequirementLineState[] =>
  (lines ?? []).map(line => ({ name: line.name, level: line.level ?? '', strength: line.strength }));

/**
 * The Job form's state: the Job as read, or a new Job. `familyId` and `levelId` fill a new Job's
 * family and level ("Add a Job here" in the matrix); they are ignored when editing.
 */
export function jobFormState(job: JobRow | null, options: { on: string; familyId?: string | null; levelId?: string | null }): JobFormState {
  const requirements = job?.requirements ?? null;
  return {
    code: job?.code ?? '',
    title: job?.title ?? '',
    description: job?.description ?? '',
    usableAsFunction: job?.usableAsFunction ?? false,
    internallyVisible: job?.internallyVisible ?? true,
    legalEntityId: job?.legalEntityId ?? '',
    familyId: (job ? job.familyId : options.familyId) ?? NONE,
    levelId: (job ? job.levelId : options.levelId) ?? NONE,
    summary: job?.summary ?? '',
    responsibilities: (job?.responsibilities ?? []).join('\n'),
    educationCode: requirements?.education?.code ?? NONE,
    educationStrength: requirements?.education?.strength ?? 'required',
    experienceMonths: requirements?.experienceMonths ? String(requirements.experienceMonths.months) : '',
    experienceStrength: requirements?.experienceMonths?.strength ?? 'preferred',
    certifications: linesState(requirements?.certifications),
    licences: linesState(requirements?.licences),
    languages: linesState(requirements?.languages),
    workingConditions: job?.workingConditions ?? '',
    packData: Object.fromEntries(Object.entries(job?.packData ?? {}).map(([pack, part]) => [pack, { ...part }])),
    validFrom: options.on,
    kind: 'change',
    reason: '',
  };
}

const linesInput = (lines: readonly RequirementLineState[]): RequirementLine[] => lines
  .filter(line => line.name.trim() !== '')
  .map(line => ({ name: line.name.trim(), level: line.level.trim() || null, strength: line.strength }));

/** The structured requirements of a form, or `null` when every part is empty. */
export function requirementsInput(state: JobFormState): JobRequirements | null {
  const value: JobRequirements = {
    education: state.educationCode !== NONE ? { code: state.educationCode, strength: state.educationStrength } : null,
    experienceMonths: state.experienceMonths !== '' ? { months: Number(state.experienceMonths), strength: state.experienceStrength } : null,
    certifications: linesInput(state.certifications),
    licences: linesInput(state.licences),
    languages: linesInput(state.languages),
  };
  const empty = value.education === null && value.experienceMonths === null
    && value.certifications.length === 0 && value.licences.length === 0 && value.languages.length === 0;
  return empty ? null : value;
}

/** The route input of a Job form: empty attribute values and empty parts are left out. */
export function jobInput(state: JobFormState) {
  const packData = Object.fromEntries(Object.entries(state.packData)
    .map(([pack, part]) => [pack, Object.fromEntries(Object.entries(part).filter(([, value]) => value !== '' && value !== null && value !== undefined))] as const)
    .filter(([, part]) => Object.keys(part).length > 0));
  return {
    code: state.code.trim(),
    title: state.title.trim(),
    description: state.description.trim() || null,
    usableAsFunction: state.usableAsFunction,
    internallyVisible: state.internallyVisible,
    legalEntityId: state.legalEntityId || null,
    familyId: state.familyId === NONE ? null : state.familyId,
    levelId: state.levelId === NONE ? null : state.levelId,
    summary: state.summary.trim() || null,
    responsibilities: state.responsibilities.split('\n').map(line => line.trim()).filter(line => line !== ''),
    requirements: requirementsInput(state),
    workingConditions: state.workingConditions.trim() || null,
    packData,
    validFrom: state.validFrom,
    kind: versionKind(state.kind),
    reason: state.reason.trim() || null,
  };
}

// --------------------------------------------------------------------------------------------- Job
// Families and Job Levels

export interface JobFamilyFormState {
  code: string;
  name: string;
  description: string;
  parentId: string;
  activeFrom: string;
  activeUntil: string;
}

export const jobFamilySchema = z.object({
  code: requiredText(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  name: requiredText(200),
  description: z.string().max(2000),
  parentId: z.string(),
  activeFrom: date,
  activeUntil: z.union([z.literal(''), date]),
}).refine(state => state.activeUntil === '' || state.activeUntil > state.activeFrom, { path: ['activeUntil'], message: 'after' });

export function jobFamilyFormState(family: JobFamilyRow | null, options: { today: string }): JobFamilyFormState {
  return {
    code: family?.code ?? '',
    name: family?.name ?? '',
    description: family?.description ?? '',
    parentId: family?.parentId ?? NONE,
    activeFrom: family?.activeFrom ?? options.today,
    activeUntil: family?.activeUntil ?? '',
  };
}

export function jobFamilyInput(state: JobFamilyFormState) {
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    description: state.description.trim() || null,
    parentId: state.parentId === NONE ? null : state.parentId,
    activeFrom: state.activeFrom,
    activeUntil: state.activeUntil || null,
  };
}

export interface JobLevelFormState {
  code: string;
  name: string;
  track: CareerTrack;
  rankInTrack: string;
  comparableRank: string;
  scopeText: string;
  activeFrom: string;
  activeUntil: string;
}

const rank = z.string().regex(/^[1-9]\d?$/);

export const jobLevelSchema = z.object({
  code: requiredText(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  name: requiredText(200),
  track: z.enum(['individual_contributor', 'management', 'executive']),
  rankInTrack: rank,
  comparableRank: z.union([z.literal(''), rank]),
  scopeText: z.string().max(2000),
  activeFrom: date,
  activeUntil: z.union([z.literal(''), date]),
}).refine(state => state.activeUntil === '' || state.activeUntil > state.activeFrom, { path: ['activeUntil'], message: 'after' });

export function jobLevelFormState(level: JobLevelRow | null, options: { today: string }): JobLevelFormState {
  return {
    code: level?.code ?? '',
    name: level?.name ?? '',
    track: level?.track ?? 'individual_contributor',
    rankInTrack: level ? String(level.rankInTrack) : '',
    comparableRank: level?.comparableRank ? String(level.comparableRank) : '',
    scopeText: level?.scopeText ?? '',
    activeFrom: level?.activeFrom ?? options.today,
    activeUntil: level?.activeUntil ?? '',
  };
}

export function jobLevelInput(state: JobLevelFormState) {
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    track: state.track,
    rankInTrack: Number(state.rankInTrack),
    comparableRank: state.comparableRank ? Number(state.comparableRank) : null,
    scopeText: state.scopeText.trim() || null,
    activeFrom: state.activeFrom,
    activeUntil: state.activeUntil || null,
  };
}

export interface LadderFormState {
  baseTitle: string;
  codePrefix: string;
  validFrom: string;
  /** One row per level of the ladder, its title editable (never concatenated by the server). */
  levels: { levelId: string; title: string; include: boolean }[];
}

export const ladderSchema = z.object({
  baseTitle: requiredText(200),
  codePrefix: requiredText(20).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  validFrom: date,
  levels: z.array(z.object({ levelId: z.string(), title: z.string().max(200), include: z.boolean() })),
}).refine(state => state.levels.some(level => level.include && level.title.trim() !== ''), { path: ['levels'], message: 'required' });

export function ladderInput(state: LadderFormState, familyId: string) {
  return {
    familyId,
    baseTitle: state.baseTitle.trim(),
    codePrefix: state.codePrefix.trim(),
    validFrom: state.validFrom,
    levels: state.levels.filter(level => level.include && level.title.trim() !== '').map(level => ({ levelId: level.levelId, title: level.title.trim() })),
  };
}

export interface CostCentreFormState {
  code: string;
  name: string;
  parentId: string;
  legalEntityId: string;
  activeFrom: string;
  activeUntil: string;
}

export const costCentreSchema = z.object({
  code: requiredText(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  name: requiredText(200),
  parentId: z.string(),
  legalEntityId: z.string(),
  activeFrom: date,
  activeUntil: z.union([z.literal(''), date]),
}).refine(state => state.activeUntil === '' || state.activeUntil > state.activeFrom, { path: ['activeUntil'], message: 'after' });

export function costCentreFormState(centre: CostCentreRow | null, options: { today: string }): CostCentreFormState {
  return {
    code: centre?.code ?? '',
    name: centre?.name ?? '',
    parentId: centre?.parentId ?? '',
    legalEntityId: centre?.legalEntityId ?? '',
    activeFrom: centre?.activeFrom ?? options.today,
    activeUntil: centre?.activeUntil ?? '',
  };
}

export function costCentreInput(state: CostCentreFormState) {
  return {
    code: state.code.trim(),
    name: state.name.trim(),
    parentId: state.parentId || null,
    legalEntityId: state.legalEntityId || null,
    activeFrom: state.activeFrom,
    activeUntil: state.activeUntil || null,
  };
}

/** The refused fields a form can mark, or the strip above its actions when it can mark none. */
export function placeFailure(fields: readonly string[], formFields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.map(field => field.split('.')[0]!).filter(field => formFields.includes(field));
  return { fields: [...new Set(known)], strip: known.length === 0 };
}

// ---------------------------------------------------------------------------------------------
// Allocation

export interface AllocationRow {
  costCentreId: string;
  share: string;
}

const SHARE = /^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/;

/** The sum of the shares in ten-thousandths, or `null` while a share is not a decimal of at most four places. */
export function allocationUnits(rows: readonly AllocationRow[]): number | null {
  let total = 0;
  for (const row of rows) {
    const text = row.share.trim();
    if (!SHARE.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    total += Number(whole) * 10000 + Number(fraction.padEnd(4, '0'));
  }
  return total;
}

/** Where an allocation stands while it is edited. */
export function allocationStatus(rows: readonly AllocationRow[]): 'empty' | 'invalid' | 'duplicate' | 'under' | 'over' | 'complete' {
  if (rows.length === 0) return 'empty';
  const centres = rows.map(row => row.costCentreId).filter(Boolean);
  if (centres.length !== rows.length) return 'invalid';
  if (new Set(centres).size !== centres.length) return 'duplicate';
  const total = allocationUnits(rows);
  if (total === null) return 'invalid';
  if (total < 10000) return 'under';
  return total > 10000 ? 'over' : 'complete';
}

/** A percentage for a share text (`'0.6'` → `60`), for display. */
export function sharePercent(share: string): number | null {
  const units = allocationUnits([{ costCentreId: 'x', share }]);
  return units === null ? null : units / 100;
}
