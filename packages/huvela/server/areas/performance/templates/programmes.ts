/**
 * Review Programmes, under `huvela.performance.configure`: standing rules that enrol each matching
 * Employment Relationship in a review when it reaches an anchor. Settings of the Organization,
 * about no Person: the Host Permission is the check; the reviews they enrol are read through the
 * `cycles` group.
 *
 * - `saveProgramme`: creates a programme (a draft) or replaces one that is not retired (send the
 *   version last read): name, template, anchor and parameters, stage offsets and eligibility rule.
 *   From a pack preset (`preset`), the anchor and the offsets are the preset's, a manager-only
 *   preset needs a template the manager alone answers, and the rule is limited to the Legal
 *   Entities whose pack offers it. A change applies to later enrolments; enrolled reviews keep their
 *   dates and template version.
 * - `setProgrammeState`: `draft → active → paused → active`, and any of them to `retired`.
 *   Activating needs a published template (and the preset's guard); it enrols at once and then
 *   every day. Pausing stops enrolling; the reviews enrolled keep their course. Retiring also
 *   cancels the reviews still `pending`.
 * - Reads: `programmes` (with the reviews enrolled by state) and `programmeOptions` (the registered
 *   anchors and the presets the Organization's packs offer).
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { type RelationshipPredicate, parseRelationshipPredicates } from '../../../kernel/people-port';
import type { Instant } from '../../../kernel/time';
import { cancelPendingOfProgramme, stopSweep, sweepProgramme } from '../cycles/enrolment';
import { ruleProblem } from '../cycles/eligibility';
import { type ReviewAnchor, reviewAnchor, reviewAnchors } from '../cycles/ports';
import { performanceReview } from '../cycles/schema';
import { type LocalizedText, PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, actorLabel, notFound, programmeKind, refuse, requirePermission } from './common';
import type { Relation } from './domain/definition';
import {
  type ProgrammeAnchor, type ProgrammeEligibility, type ProgrammeState, type StageOffsets, canMove, offsetsProblem, stageOffsetsSchema,
} from './domain/programme';
import { type OfferedPreset, offeredPreset, offeredPresets } from './presets';
import { performanceReviewProgramme, performanceTemplate, performanceTemplateVersion } from './schema';
import { findTemplate } from './templates';

type ProgrammeRow = typeof performanceReviewProgramme.$inferSelect;

const MAX_NAME = 120;
const MAX_MIN_DAYS = 3650;

export async function findProgramme(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ProgrammeRow> {
  const query = ctx.tx.select().from(performanceReviewProgramme)
    .where(and(eq(performanceReviewProgramme.organizationId, ctx.organization.id), eq(performanceReviewProgramme.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw notFound('performance_programme');
  return row;
}

// ---------------------------------------------------------------------------------------------
// Views

export interface ProgrammeView {
  readonly id: Id;
  readonly name: string;
  readonly state: ProgrammeState;
  readonly version: number;
  readonly template: {
    readonly id: Id;
    readonly code: string;
    readonly name: LocalizedText;
    /** The version in force, which the next enrolment pins; none before the first publication. */
    readonly current: { readonly id: Id; readonly number: number; readonly relations: readonly Relation[] } | null;
  };
  readonly anchor: ProgrammeAnchor & { readonly labelKey: string | null };
  readonly offsets: StageOffsets;
  readonly rule: ProgrammeEligibility;
  readonly preset: { readonly code: string; readonly labelKey: string | null } | null;
  /** The reviews it enrolled, by state. */
  readonly reviews: { readonly pending: number; readonly running: number; readonly ended: number };
  readonly updatedAt: Instant;
}

async function programmeView(ctx: OperationContext, row: ProgrammeRow, presets?: readonly OfferedPreset[]): Promise<ProgrammeView> {
  const template = await findTemplate(ctx, row.templateId);
  const [current] = template.currentVersionId
    ? await ctx.tx.select().from(performanceTemplateVersion)
        .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), eq(performanceTemplateVersion.id, template.currentVersionId)))
    : [];
  const counts = await ctx.tx.select({ state: performanceReview.state, count: sql<number>`count(*)::int` }).from(performanceReview)
    .where(and(eq(performanceReview.organizationId, ctx.organization.id), eq(performanceReview.programmeId, row.id)))
    .groupBy(performanceReview.state);
  const reviews = { pending: 0, running: 0, ended: 0 };
  for (const entry of counts) {
    if (entry.state === 'pending') reviews.pending += entry.count;
    else if (entry.state === 'released' || entry.state === 'interrupted' || entry.state === 'cancelled') reviews.ended += entry.count;
    else reviews.running += entry.count;
  }
  const offered = row.preset ? (presets ?? await offeredPresets(ctx)).find(preset => preset.code === row.preset) ?? null : null;
  return {
    id: row.id,
    name: row.name,
    state: row.state,
    version: row.version,
    template: {
      id: template.id,
      code: template.code,
      name: template.draft.name,
      current: current ? { id: current.id, number: current.number, relations: current.definition.relations } : null,
    },
    anchor: { kind: row.anchor, parameters: row.anchorParameters, labelKey: reviewAnchor(row.anchor)?.labelKey ?? null },
    offsets: row.offsets,
    rule: row.eligibility,
    preset: row.preset ? { code: row.preset, labelKey: offered?.labelKey ?? null } : null,
    reviews,
    updatedAt: row.updatedAt,
  };
}

// ---------------------------------------------------------------------------------------------
// Saving

export interface ProgrammeRuleInput {
  readonly predicates?: readonly unknown[];
  readonly minDaysSinceAdmission?: number | null;
  readonly include?: readonly Id[];
  readonly exclude?: readonly Id[];
}

export interface SaveProgrammeInput {
  /** The programme replaced; none creates one. */
  readonly programmeId?: Id | null;
  readonly name: string;
  readonly templateId: Id;
  /** Ignored for a programme made from a preset. */
  readonly anchor?: { readonly kind: string; readonly parameters?: Readonly<Record<string, unknown>> } | null;
  /** Ignored for a programme made from a preset. */
  readonly offsets?: StageOffsets | null;
  readonly rule?: ProgrammeRuleInput;
  /** A pack preset to make the programme from (creation only). */
  readonly preset?: string | null;
  readonly id?: Id;
}

function anchorOf(input: SaveProgrammeInput['anchor']): { readonly anchor: ReviewAnchor; readonly parameters: Readonly<Record<string, unknown>> } {
  const anchor = input && typeof input.kind === 'string' ? reviewAnchor(input.kind) : null;
  if (!anchor) throw refuse('invalid_input', 'anchor_unknown', ['anchor', 'kind']);
  const parameters = anchor.parameters(input?.parameters ?? {});
  if (parameters === null) throw refuse('invalid_input', 'anchor_parameters_invalid', ['anchor', 'parameters']);
  return { anchor, parameters };
}

function offsetsOf(input: unknown): StageOffsets {
  const parsed = stageOffsetsSchema.safeParse(input);
  if (!parsed.success) throw refuse('invalid_input', 'offset_invalid', ['offsets', ...(parsed.error.issues[0]?.path.map(String) ?? [])]);
  const problem = offsetsProblem(parsed.data);
  if (problem) throw refuse('invalid_input', problem.problem, ['offsets', problem.field]);
  return parsed.data;
}

function ruleOf(input: ProgrammeRuleInput | undefined): ProgrammeEligibility {
  let predicates: readonly RelationshipPredicate[];
  try {
    predicates = parseRelationshipPredicates(input?.predicates ?? []);
  }
  catch {
    throw refuse('invalid_input', 'predicates_invalid', ['rule', 'predicates']);
  }
  const minimum = input?.minDaysSinceAdmission ?? null;
  if (minimum !== null && (!Number.isInteger(minimum) || minimum < 0 || minimum > MAX_MIN_DAYS)) {
    throw refuse('invalid_input', 'min_days_invalid', ['rule', 'minDaysSinceAdmission']);
  }
  const rule = { predicates, minDaysSinceAdmission: minimum, include: [...new Set(input?.include ?? [])], exclude: [...new Set(input?.exclude ?? [])] };
  const problem = ruleProblem({ predicates, admittedOnOrBefore: null, include: rule.include, exclude: rule.exclude });
  if (problem) throw refuse('invalid_input', problem, ['rule', 'include']);
  return rule;
}

/** A preset programme's rule: within the Legal Entities whose pack offers the preset. */
function presetRule(rule: ProgrammeEligibility, preset: OfferedPreset): ProgrammeEligibility {
  const entities = rule.predicates.find((predicate): predicate is Extract<RelationshipPredicate, { kind: 'legal_entity' }> => predicate.kind === 'legal_entity');
  if (!entities) return { ...rule, predicates: [{ kind: 'legal_entity', values: [...preset.legalEntityIds] }, ...rule.predicates] };
  if (entities.values.some(id => !preset.legalEntityIds.includes(id))) throw refuse('invalid_input', 'preset_outside_pack', ['rule', 'predicates']);
  return rule;
}

/** The Relations of a template as it stands: its version in force, else its draft. */
async function relationsOf(ctx: OperationContext, templateId: Id): Promise<readonly Relation[]> {
  const template = await findTemplate(ctx, templateId);
  if (!template.currentVersionId) return template.draft.definition.relations;
  const [version] = await ctx.tx.select({ definition: performanceTemplateVersion.definition }).from(performanceTemplateVersion)
    .where(and(eq(performanceTemplateVersion.organizationId, ctx.organization.id), eq(performanceTemplateVersion.id, template.currentVersionId)));
  return version?.definition.relations ?? template.draft.definition.relations;
}

async function checkGuard(ctx: OperationContext, preset: OfferedPreset | null, templateId: Id): Promise<void> {
  if (!preset?.managerOnly) return;
  const relations = await relationsOf(ctx, templateId);
  if (relations.some(relation => relation !== 'manager')) throw refuse('invalid_input', 'preset_manager_only', ['templateId']);
}

/** Creates a programme (a draft) or replaces one (send the version last read). */
export const saveProgramme = defineCommand('performance.saveProgramme', async (ctx, input: SaveProgrammeInput): Promise<ProgrammeView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length === 0 || name.length > MAX_NAME) throw refuse('invalid_input', 'name_required', ['name']);
  const template = await findTemplate(ctx, input.templateId);
  if (template.state === 'retired') throw refuse('domain_rule_violated', 'template_retired', ['templateId']);
  const existing = input.programmeId ? await findProgramme(ctx, input.programmeId, { lock: true }) : null;
  if (existing) {
    ctx.expectVersion(existing.version);
    if (existing.state === 'retired') throw refuse('domain_rule_violated', 'programme_retired');
  }
  const presetCode = existing ? existing.preset : input.preset ?? null;
  const preset = presetCode ? await offeredPreset(ctx, presetCode) : null;
  if (presetCode && !preset) throw refuse('invalid_input', 'preset_unknown', ['preset']);
  let rule = ruleOf(input.rule);
  let anchor: ProgrammeAnchor;
  let offsets: StageOffsets;
  if (preset) {
    anchor = preset.anchor;
    offsets = preset.offsets;
    rule = presetRule(rule, preset);
    await checkGuard(ctx, preset, template.id);
  }
  else {
    const found = anchorOf(input.anchor);
    anchor = { kind: found.anchor.code, parameters: found.parameters };
    offsets = offsetsOf(input.offsets);
  }
  const values = {
    name,
    templateId: template.id,
    anchor: anchor.kind,
    anchorParameters: anchor.parameters,
    offsets,
    eligibility: rule,
    updatedAt: ctx.clock.now(),
    updatedBy: actorLabel(ctx),
  };
  if (existing) {
    const [updated] = await ctx.tx.update(performanceReviewProgramme).set({ ...values, version: existing.version + 1 })
      .where(eq(performanceReviewProgramme.id, existing.id))
      .returning();
    await recordAuditEvent(ctx, {
      action: 'performance.programme.saved',
      subject: { kind: programmeKind, id: existing.id },
      changes: [{ table: performanceReviewProgramme, id: existing.id, fields: [performanceReviewProgramme.name, performanceReviewProgramme.templateId, performanceReviewProgramme.offsets, performanceReviewProgramme.eligibility] }],
    });
    return programmeView(ctx, updated!);
  }
  const [created] = await ctx.tx.insert(performanceReviewProgramme).values({
    id: input.id ?? newId(),
    organizationId: ctx.organization.id,
    state: 'draft',
    preset: preset?.code ?? null,
    ...values,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'performance.programme.created',
    subject: { kind: programmeKind, id: created!.id },
    changes: [{
      table: performanceReviewProgramme,
      id: created!.id,
      fields: [{ column: performanceReviewProgramme.name, to: name }, { column: performanceReviewProgramme.anchor, to: anchor.kind }, performanceReviewProgramme.offsets, performanceReviewProgramme.preset],
    }],
  });
  return programmeView(ctx, created!);
});

async function activate(ctx: CommandContext, row: ProgrammeRow): Promise<void> {
  const template = await findTemplate(ctx, row.templateId);
  if (template.state === 'retired') throw refuse('domain_rule_violated', 'template_retired');
  if (!template.currentVersionId) throw refuse('domain_rule_violated', 'template_not_published');
  if (!reviewAnchor(row.anchor)) throw refuse('domain_rule_violated', 'anchor_unknown');
  if (row.preset) {
    const preset = await offeredPreset(ctx, row.preset);
    if (!preset) throw refuse('domain_rule_violated', 'preset_unknown');
    await checkGuard(ctx, preset, row.templateId);
  }
}

/**
 * Moves a programme to another state (send the version last read). Activating enrols at once the
 * relationships its rule takes in and whose anchor is known.
 */
export const setProgrammeState = defineCommand('performance.setProgrammeState', async (ctx, input: { programmeId: Id; state: ProgrammeState }): Promise<ProgrammeView> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const row = await findProgramme(ctx, input.programmeId, { lock: true });
  ctx.expectVersion(row.version);
  if (!canMove(row.state, input.state)) throw refuse('domain_rule_violated', 'programme_state_invalid', ['state'], { from: row.state, to: input.state });
  if (input.state === 'active') await activate(ctx, row);
  const [updated] = await ctx.tx.update(performanceReviewProgramme)
    .set({ state: input.state, updatedAt: ctx.clock.now(), updatedBy: actorLabel(ctx), version: row.version + 1 })
    .where(eq(performanceReviewProgramme.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'performance.programme.state_changed',
    subject: { kind: programmeKind, id: row.id },
    changes: [{ table: performanceReviewProgramme, id: row.id, fields: [{ column: performanceReviewProgramme.state, from: row.state, to: input.state }] }],
  });
  if (input.state === 'active') {
    await sweepProgramme(ctx, row.id);
  }
  else {
    await stopSweep(ctx, row.id);
    if (input.state === 'retired') await cancelPendingOfProgramme(ctx, row.id, 'programme_retired');
  }
  return programmeView(ctx, updated!);
});

// ---------------------------------------------------------------------------------------------
// Reads

const canRead = (ctx: OperationContext) => {
  if (!ctx.can(PERFORMANCE_MANAGE)) requirePermission(ctx, PERFORMANCE_CONFIGURE);
};

/** Every programme, by name, with the reviews it enrolled. */
export const programmes = defineQuery('performance.programmes', async (ctx, _input: Record<string, never>): Promise<ProgrammeView[]> => {
  canRead(ctx);
  const rows = await ctx.tx.select().from(performanceReviewProgramme)
    .where(eq(performanceReviewProgramme.organizationId, ctx.organization.id))
    .orderBy(asc(performanceReviewProgramme.name), asc(performanceReviewProgramme.id));
  const presets = rows.some(row => row.preset) ? await offeredPresets(ctx) : [];
  const views: ProgrammeView[] = [];
  for (const row of rows) views.push(await programmeView(ctx, row, presets));
  return views;
});

/** One programme. */
export const programme = defineQuery('performance.programme', async (ctx, input: { programmeId: Id }): Promise<ProgrammeView> => {
  canRead(ctx);
  return programmeView(ctx, await findProgramme(ctx, input.programmeId));
});

export interface ProgrammeOptions {
  readonly anchors: readonly { readonly code: string; readonly labelKey: string; readonly followsMoves: boolean }[];
  readonly presets: readonly OfferedPreset[];
  /** Templates a programme may enrol into: not retired, by code. */
  readonly templates: readonly { readonly id: Id; readonly code: string; readonly name: LocalizedText; readonly published: boolean; readonly relations: readonly Relation[] }[];
}

/** What a programme form offers: the registered anchors, the packs' presets and the templates. */
export const programmeOptions = defineQuery('performance.programmeOptions', async (ctx, _input: Record<string, never>): Promise<ProgrammeOptions> => {
  requirePermission(ctx, PERFORMANCE_CONFIGURE);
  const templates = await ctx.tx.select().from(performanceTemplate)
    .where(eq(performanceTemplate.organizationId, ctx.organization.id))
    .orderBy(asc(performanceTemplate.code));
  const usable: ProgrammeOptions['templates'][number][] = [];
  for (const row of templates) {
    if (row.state === 'retired') continue;
    usable.push({ id: row.id, code: row.code, name: row.draft.name, published: row.currentVersionId !== null, relations: await relationsOf(ctx, row.id) });
  }
  return {
    anchors: reviewAnchors().map(anchor => ({ code: anchor.code, labelKey: anchor.labelKey, followsMoves: anchor.followsMoves })),
    presets: await offeredPresets(ctx),
    templates: usable,
  };
});
