/**
 * The competency library (ADR 0103): Competencies with immutable versions. Saving a competency
 * writes a new version (the first one creates it); a version names the Proficiency Scale version it
 * is rated on, its ordered Behaviours and optional per-level anchors that replace the scale's. A
 * review pins version ids and copies their texts, so editing the library never changes what a
 * closed review asked. Retiring a competency stops offering it; profiles that name it skip it from
 * then on and its assessments stay.
 *
 * A competency of group `values` may cite one Company Value: a new reference is checked with
 * `org.companyValueReference` (a retired value is refused) and the version stores the code and the
 * label shown then; a later version that keeps the same code keeps what was stored.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { type AuditChange, type AuditField, recordAuditEvent } from '../../kernel/audit';
import { type CatalogItemView, catalogItems } from '../../kernel/catalog';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { Instant } from '../../kernel/time';
import { companyValueReference } from '../org';
import { actorLabel, cleanText, competencyGroup, competencyKind, notFound, recordCode, refuse } from './kinds';
import { type ScaleVersionView, scaleVersion, scaleVersionsById } from './scales';
import {
  type CompetencyKind, type CompetencyState, type LocalizedText, type StoredBehaviour, type StoredCompanyValue, type StoredScaleLevel, competenciesCompetency,
  competenciesCompetencyVersion,
} from './schema';

export interface BehaviourInput {
  /** Kept from the version being edited; a new Behaviour has none. */
  readonly id?: string | null;
  readonly text: LocalizedText;
}

export interface CompetencyInput {
  readonly code: string;
  readonly name: LocalizedText;
  readonly description?: LocalizedText | null;
  readonly kind?: CompetencyKind | null;
  readonly groupCode: string;
  readonly scaleVersionId: Id;
  readonly behaviours?: readonly BehaviourInput[];
  /** Anchors per level (`"3"`) that replace the scale's for this competency. */
  readonly anchors?: Readonly<Record<string, LocalizedText>> | null;
  /** The code of the Company Value a competency of group `values` cites; refused for another group. */
  readonly companyValue?: string | null;
}

/** A level as a competency shows it: the scale's name, and its own anchor when it has one. */
export interface EffectiveLevel extends StoredScaleLevel {
  /** The anchor is the competency's own, not the scale's. */
  readonly ownAnchor: boolean;
}

export interface CompetencyVersionView {
  readonly id: Id;
  readonly number: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly groupCode: string;
  readonly scaleVersionId: Id;
  readonly behaviours: readonly StoredBehaviour[];
  readonly anchors: Readonly<Record<string, LocalizedText>>;
  readonly levels: readonly EffectiveLevel[];
  /** The Company Value cited (group `values` only), as it was shown when it was cited. */
  readonly companyValue: StoredCompanyValue | null;
  readonly publishedAt: Instant;
}

export interface CompetencyRow {
  readonly id: Id;
  readonly code: string;
  readonly state: CompetencyState;
  readonly version: number;
  readonly current: CompetencyVersionView;
  readonly scaleFamily: string | null;
  readonly scaleName: LocalizedText | null;
  readonly scaleNumber: number | null;
}

export interface CompetencyGroupView {
  readonly code: string;
  readonly labelKey: string | null;
  readonly labels: Readonly<Record<string, string>>;
}

export interface LibraryView {
  readonly competencies: readonly CompetencyRow[];
  readonly groups: readonly CompetencyGroupView[];
}

export interface CompetencyDetail extends CompetencyRow {
  /** The version asked for (the current one by default). */
  readonly shown: CompetencyVersionView;
  readonly scale: ScaleVersionView;
  /** Every version, the latest first. */
  readonly versions: readonly { readonly id: Id; readonly number: number; readonly name: LocalizedText; readonly publishedAt: Instant }[];
  readonly groups: readonly CompetencyGroupView[];
}

/** One line of the catalogue other areas read (recruiting scorecards, learning). */
export interface CatalogueEntry {
  readonly id: Id;
  readonly code: string;
  readonly versionId: Id;
  readonly versionNumber: number;
  readonly name: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly groupCode: string;
  readonly scaleVersionId: Id;
}

type CompetencyRowDb = typeof competenciesCompetency.$inferSelect;
type VersionRowDb = typeof competenciesCompetencyVersion.$inferSelect;

function effectiveLevels(levels: readonly StoredScaleLevel[], anchors: Readonly<Record<string, LocalizedText>>): EffectiveLevel[] {
  return levels.map((level) => {
    const own = anchors[String(level.level)];
    return own && Object.keys(own).length > 0 ? { ...level, anchor: own, ownAnchor: true } : { ...level, ownAnchor: false };
  });
}

function versionView(row: VersionRowDb, levels: readonly StoredScaleLevel[]): CompetencyVersionView {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    description: row.description,
    kind: row.kind ?? null,
    groupCode: row.groupCode,
    scaleVersionId: row.scaleVersionId,
    behaviours: row.behaviours,
    anchors: row.anchors,
    levels: effectiveLevels(levels, row.anchors),
    companyValue: row.companyValue ?? null,
    publishedAt: row.publishedAt,
  };
}

async function groupsOf(ctx: OperationContext): Promise<CompetencyGroupView[]> {
  const view = await catalogItems(ctx, { kind: competencyGroup.key });
  return view.items.map((item: CatalogItemView) => ({ code: item.code, labelKey: item.labelKey, labels: item.labels }));
}

/** A competency of the Organization, or `not_found`. */
export async function findCompetency(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<CompetencyRowDb> {
  const query = ctx.tx.select().from(competenciesCompetency).where(and(eq(competenciesCompetency.organizationId, ctx.organization.id), eq(competenciesCompetency.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('competency');
  return row;
}

/** Every version of these competencies, the latest first per competency. */
export async function competencyVersionsAt(ctx: OperationContext, ids: readonly Id[], at: Instant): Promise<Id[]> {
  const versions = await versionsOf(ctx, ids);
  return [...versions.values()].flatMap((rows) => {
    const version = rows.find(row => Instant.compare(row.publishedAt, at) <= 0);
    return version ? [version.id] : [];
  });
}

async function versionsOf(ctx: OperationContext, competencyIds: readonly Id[]): Promise<Map<Id, VersionRowDb[]>> {
  const byCompetency = new Map<Id, VersionRowDb[]>();
  if (competencyIds.length === 0) return byCompetency;
  const rows = await ctx.tx.select().from(competenciesCompetencyVersion)
    .where(and(eq(competenciesCompetencyVersion.organizationId, ctx.organization.id), inArray(competenciesCompetencyVersion.competencyId, [...new Set(competencyIds)])))
    .orderBy(asc(competenciesCompetencyVersion.competencyId), desc(competenciesCompetencyVersion.number));
  for (const row of rows) byCompetency.set(row.competencyId, [...(byCompetency.get(row.competencyId) ?? []), row]);
  return byCompetency;
}

/**
 * The current version of each of these competencies with its effective levels, for the reads of
 * this area (profiles, standing). Unknown ids are left out.
 */
export async function currentVersions(ctx: OperationContext, competencyIds: readonly Id[]): Promise<Map<Id, { competency: CompetencyRowDb; version: CompetencyVersionView }>> {
  const found = new Map<Id, { competency: CompetencyRowDb; version: CompetencyVersionView }>();
  if (competencyIds.length === 0) return found;
  const rows = await ctx.tx.select().from(competenciesCompetency)
    .where(and(eq(competenciesCompetency.organizationId, ctx.organization.id), inArray(competenciesCompetency.id, [...new Set(competencyIds)])));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  const scales = await scaleVersionsById(ctx, [...versions.values()].flatMap(list => list.slice(0, 1).map(version => version.scaleVersionId)));
  for (const row of rows) {
    const latest = versions.get(row.id)?.[0];
    if (!latest) continue;
    found.set(row.id, { competency: row, version: versionView(latest, scales.get(latest.scaleVersionId)?.levels ?? []) });
  }
  return found;
}

/** Competency versions by id (any version, not only the current one), with their effective levels. */
export async function competencyVersionsById(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, CompetencyVersionView & { competencyId: Id }>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(competenciesCompetencyVersion)
    .where(and(eq(competenciesCompetencyVersion.organizationId, ctx.organization.id), inArray(competenciesCompetencyVersion.id, [...new Set(ids)])));
  const scales = await scaleVersionsById(ctx, rows.map(row => row.scaleVersionId));
  return new Map(rows.map(row => [row.id, { ...versionView(row, scales.get(row.scaleVersionId)?.levels ?? []), competencyId: row.competencyId }]));
}

// ---------------------------------------------------------------------------------------------
// Commands

interface CheckedVersion {
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly groupCode: string;
  readonly scaleVersionId: Id;
  readonly behaviours: readonly StoredBehaviour[];
  readonly anchors: Readonly<Record<string, LocalizedText>>;
  readonly companyValue: StoredCompanyValue | null;
}

/** The group whose competencies may cite a Company Value. */
const VALUES_GROUP = 'values';

/** What the version stores about the Company Value it cites: kept from the previous version when the code is the same, else a new reference. */
async function checkedCompanyValue(ctx: CommandContext, input: CompetencyInput, previous: VersionRowDb | null): Promise<StoredCompanyValue | null> {
  const code = input.companyValue?.trim() ?? '';
  if (code === '') return null;
  if (input.groupCode !== VALUES_GROUP) throw refuse('invalid_input', 'company_value_outside_values', ['companyValue']);
  const kept = previous?.companyValue;
  if (kept && kept.code === code) return kept;
  const reference = await companyValueReference(ctx, { code });
  return { code: reference.code, labels: reference.labels, labelKey: reference.labelKey };
}

async function checkedVersion(ctx: CommandContext, input: CompetencyInput, previous: VersionRowDb | null): Promise<CheckedVersion> {
  const name = cleanText(input.name, ['name'], true);
  const description = cleanText(input.description, ['description'], false);
  const groups = await groupsOf(ctx);
  if (!groups.some(group => group.code === input.groupCode)) throw refuse('invalid_input', 'group_unknown', ['groupCode']);
  const scales = await scaleVersionsById(ctx, [input.scaleVersionId]);
  const scale = scales.get(input.scaleVersionId);
  if (!scale) throw refuse('invalid_input', 'scale_unknown', ['scaleVersionId']);
  const knownIds = new Set((previous?.behaviours ?? []).map(behaviour => behaviour.id));
  const seen = new Set<string>();
  const behaviours: StoredBehaviour[] = [];
  for (const [index, behaviour] of (input.behaviours ?? []).entries()) {
    const text = cleanText(behaviour.text, ['behaviours', index, 'text'], true);
    const kept = behaviour.id && knownIds.has(behaviour.id) && !seen.has(behaviour.id) ? behaviour.id : null;
    const id = kept ?? newId();
    seen.add(id);
    behaviours.push({ id, text });
  }
  const anchors: Record<string, LocalizedText> = {};
  for (const [level, text] of Object.entries(input.anchors ?? {})) {
    const number = Number(level);
    if (!scale.levels.some(candidate => candidate.level === number)) throw refuse('invalid_input', 'anchor_level_unknown', ['anchors', level]);
    const cleaned = cleanText(text, ['anchors', level], false);
    if (Object.keys(cleaned).length > 0) anchors[String(number)] = cleaned;
  }
  const companyValue = await checkedCompanyValue(ctx, input, previous);
  return { name, description, kind: input.kind ?? null, groupCode: input.groupCode, scaleVersionId: scale.id, behaviours, anchors, companyValue };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function unchanged(previous: VersionRowDb, next: CheckedVersion): boolean {
  return sameJson(previous.name, next.name)
    && sameJson(previous.description, next.description)
    && (previous.kind ?? null) === next.kind
    && previous.groupCode === next.groupCode
    && previous.scaleVersionId === next.scaleVersionId
    && sameJson(previous.behaviours, next.behaviours)
    && sameJson(previous.anchors, next.anchors)
    && (previous.companyValue?.code ?? null) === (next.companyValue?.code ?? null);
}

async function refuseDuplicateCode(ctx: CommandContext, code: string, except: Id | null): Promise<void> {
  const [taken] = await ctx.tx.select({ id: competenciesCompetency.id }).from(competenciesCompetency)
    .where(and(eq(competenciesCompetency.organizationId, ctx.organization.id), eq(competenciesCompetency.code, code)));
  if (taken && taken.id !== except) throw refuse('domain_rule_violated', 'duplicate_code', ['code'], { code });
}

/** The audit change that names a new version row and its number. */
const versionChange = (id: Id, number: number): AuditChange => ({
  table: competenciesCompetencyVersion,
  id,
  fields: [{ column: competenciesCompetencyVersion.number, to: number }],
});

async function insertVersion(ctx: CommandContext, competencyId: Id, number: number, value: CheckedVersion): Promise<Id> {
  const id = newId();
  await ctx.tx.insert(competenciesCompetencyVersion).values({
    id,
    organizationId: ctx.organization.id,
    competencyId,
    number,
    ...value,
    publishedAt: ctx.clock.now(),
    publishedBy: actorLabel(ctx),
  });
  return id;
}

/**
 * Saves a competency. Without `id` it creates the competency and its first version (`newId`
 * chooses the id, for the demo and import); with `id` and the version last read it writes the next
 * version, and changes the code at once. Saving what the current version already says is refused,
 * so every save leaves a trace.
 */
export const saveCompetency = defineCommand('competencies.saveCompetency', async (ctx, input: CompetencyInput & { id?: Id; newId?: Id }): Promise<CompetencyDetail> => {
  const code = recordCode(input.code);
  if (!input.id) {
    const id = input.newId ?? newId();
    await refuseDuplicateCode(ctx, code, null);
    const value = await checkedVersion(ctx, input, null);
    await ctx.tx.insert(competenciesCompetency).values({ id, organizationId: ctx.organization.id, code });
    const versionId = await insertVersion(ctx, id, 1, value);
    await recordAuditEvent(ctx, {
      action: 'competencies.competency.created',
      subject: { kind: competencyKind, id },
      changes: [versionChange(versionId, 1)],
    });
    return competencyDetail(ctx, { id });
  }
  const row = await findCompetency(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state === 'retired') throw refuse('domain_rule_violated', 'competency_retired', null);
  const previous = (await versionsOf(ctx, [row.id])).get(row.id)?.[0] ?? null;
  if (code !== row.code) await refuseDuplicateCode(ctx, code, row.id);
  const value = await checkedVersion(ctx, input, previous);
  const versionChanged = previous === null || !unchanged(previous, value);
  if (!versionChanged && code === row.code) throw refuse('domain_rule_violated', 'nothing_changed', null);
  const fields: AuditField[] = code !== row.code ? [{ column: competenciesCompetency.code, from: row.code, to: code }] : [];
  await ctx.tx.update(competenciesCompetency)
    .set({ code, version: sql`${competenciesCompetency.version} + 1` })
    .where(eq(competenciesCompetency.id, row.id));
  const changes: AuditChange[] = fields.length > 0 ? [{ table: competenciesCompetency, id: row.id, fields }] : [];
  if (versionChanged) {
    const number = (previous?.number ?? 0) + 1;
    changes.push(versionChange(await insertVersion(ctx, row.id, number, value), number));
  }
  await recordAuditEvent(ctx, {
    action: 'competencies.competency.revised',
    subject: { kind: competencyKind, id: row.id },
    changes,
  });
  return competencyDetail(ctx, { id: row.id });
});

/** Stops offering a competency. Its versions, profile rows and assessments stay; profiles skip it. */
export const retireCompetency = defineCommand('competencies.retireCompetency', async (ctx, input: { id: Id; reason?: string | null }): Promise<CompetencyDetail> => {
  const row = await findCompetency(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  if (row.state === 'retired') throw refuse('domain_rule_violated', 'competency_retired', null);
  await ctx.tx.update(competenciesCompetency)
    .set({ state: 'retired', retiredAt: ctx.clock.now(), version: sql`${competenciesCompetency.version} + 1` })
    .where(eq(competenciesCompetency.id, row.id));
  const reason = input.reason?.trim();
  await recordAuditEvent(ctx, {
    action: 'competencies.competency.retired',
    subject: { kind: competencyKind, id: row.id },
    ...(reason ? { reason } : {}),
    changes: [{ table: competenciesCompetency, id: row.id, fields: [{ column: competenciesCompetency.state, from: 'active', to: 'retired' }] }],
  });
  return competencyDetail(ctx, { id: row.id });
});

// ---------------------------------------------------------------------------------------------
// Queries

function rowOf(row: CompetencyRowDb, current: CompetencyVersionView, scale: { family: string; name: LocalizedText; number: number } | undefined): CompetencyRow {
  return { id: row.id, code: row.code, state: row.state, version: row.version, current, scaleFamily: scale?.family ?? null, scaleName: scale?.name ?? null, scaleNumber: scale?.number ?? null };
}

/** The library: competencies with their current version, filtered; and the groups they are filed under. */
export const library = defineQuery('competencies.library', async (ctx, input: { includeRetired?: boolean; groupCode?: string | null; kind?: CompetencyKind | null }): Promise<LibraryView> => {
  const rows = await ctx.tx.select().from(competenciesCompetency)
    .where(eq(competenciesCompetency.organizationId, ctx.organization.id))
    .orderBy(asc(competenciesCompetency.code));
  const versions = await versionsOf(ctx, rows.map(row => row.id));
  const scales = await scaleVersionsById(ctx, [...versions.values()].flatMap(list => list.slice(0, 1).map(version => version.scaleVersionId)));
  const competencies: CompetencyRow[] = [];
  for (const row of rows) {
    if (row.state === 'retired' && !input.includeRetired) continue;
    const latest = versions.get(row.id)?.[0];
    if (!latest) continue;
    if (input.groupCode && latest.groupCode !== input.groupCode) continue;
    if (input.kind && latest.kind !== input.kind) continue;
    const scale = scales.get(latest.scaleVersionId);
    competencies.push(rowOf(row, versionView(latest, scale?.levels ?? []), scale));
  }
  return { competencies, groups: await groupsOf(ctx) };
});

/** One competency with every version; `version` shows an older one. */
export const competencyDetail = defineQuery('competencies.competency', async (ctx, input: { id: Id; version?: number | null }): Promise<CompetencyDetail> => {
  const row = await findCompetency(ctx, input.id);
  const versions = (await versionsOf(ctx, [row.id])).get(row.id) ?? [];
  const latest = versions[0];
  if (!latest) throw notFound('competency');
  const shownRow = input.version ? versions.find(version => version.number === input.version) : latest;
  if (!shownRow) throw notFound('competency');
  const scales = await scaleVersionsById(ctx, [latest.scaleVersionId, shownRow.scaleVersionId]);
  const scale = await scaleVersion(ctx, { id: shownRow.scaleVersionId });
  const current = versionView(latest, scales.get(latest.scaleVersionId)?.levels ?? []);
  return {
    ...rowOf(row, current, scales.get(latest.scaleVersionId)),
    shown: versionView(shownRow, scales.get(shownRow.scaleVersionId)?.levels ?? []),
    scale,
    versions: versions.map(version => ({ id: version.id, number: version.number, name: version.name, publishedAt: version.publishedAt })),
    groups: await groupsOf(ctx),
  };
});

/** Alias of the detail read under the name of the session's module map. */
export const competencyOf = competencyDetail;

/**
 * The catalogue other areas read (recruiting scorecards, learning): every active competency with its
 * current version. Organization data, no personal data: no access check beyond the caller's own.
 */
export const catalogue = defineQuery('competencies.catalogue', async (ctx, _input: Record<string, never>): Promise<CatalogueEntry[]> => {
  const view = await library(ctx, {});
  return view.competencies.map(row => ({
    id: row.id,
    code: row.code,
    versionId: row.current.id,
    versionNumber: row.current.number,
    name: row.current.name,
    kind: row.current.kind,
    groupCode: row.current.groupCode,
    scaleVersionId: row.current.scaleVersionId,
  }));
});
