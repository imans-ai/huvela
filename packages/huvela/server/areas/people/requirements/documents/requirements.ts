/**
 * Document requirements: which documents each relationship needs, from the pack and from the
 * Organization.
 *
 * - `saveDocumentRequirement`: either the Organization's own requirement (type, closed predicates,
 *   trigger, severity, days to send; a type the pack forbids is refused, one that needs a
 *   justification must carry the reason and name the Job), or the mark on a pack requirement that
 *   it is "held outside Huvela", with a reason (a `null` reason removes the mark). A pack requirement
 *   can never be dropped or edited.
 * - `documentRequirementRules(ctx, { legalEntityId? })`: the requirements in force for a Legal
 *   Entity's pack, with the Organization's inactive ones, for People settings.
 * - Inside the area: `effectiveRequirements(ctx, country, date)`, the merged set completeness and
 *   command validation both read; `packsInUse`.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { documentType } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { getLegalEntity, listLegalEntities } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { defaultCountry } from '../../identity/persons/identity';
import {
  type EffectiveRequirement, type OrganizationRequirement, type Predicate, SEVERITIES, type Severity, type Trigger, checkPredicates, checkTrigger,
  mergeRequirements,
} from './domain/rules';
import { notFound, refuse } from './errors';
import { CONFIGURE, documentRequirementKind, requirementsToday } from './kinds';
import { restrictionOf } from './policies';
import { peopleDocumentRequirement } from './schema';
import { type ServingRequirements, requirementsPortFor } from './serving';

type RequirementRow = typeof peopleDocumentRequirement.$inferSelect;

const organizationRequirementOf = (row: RequirementRow): OrganizationRequirement => ({
  id: row.id,
  source: row.source,
  packKey: row.packKey,
  type: row.typeCode,
  predicates: row.predicates,
  trigger: row.trigger,
  severity: row.severity,
  dueDays: row.dueDays,
  justification: row.justification,
  heldOutsideReason: row.heldOutsideReason,
  active: row.active,
  version: row.version,
});

async function requirementRows(ctx: OperationContext): Promise<RequirementRow[]> {
  return ctx.tx.select().from(peopleDocumentRequirement).where(eq(peopleDocumentRequirement.organizationId, ctx.organization.id));
}

/** The requirements in force for a country on a date: the pack's (with their marks) and the Organization's own active ones. */
export async function effectiveRequirements(ctx: OperationContext, country: string, on: LocalDate): Promise<{ serving: ServingRequirements; requirements: EffectiveRequirement[] }> {
  const serving = requirementsPortFor(country, on);
  const rows = await requirementRows(ctx);
  return { serving, requirements: mergeRequirements({ code: serving.pack, requirements: serving.port.requirements }, rows.map(organizationRequirementOf)) };
}

/** The packs serving the Organization's Legal Entities in use, one entry per pack. */
export async function packsInUse(ctx: OperationContext, on: LocalDate): Promise<ServingRequirements[]> {
  const entities = await listLegalEntities(ctx, { includeInactive: false });
  const byPack = new Map<string, ServingRequirements>();
  for (const country of new Set(entities.map(entity => entity.country))) {
    const serving = requirementsPortFor(country, on);
    if (!byPack.has(serving.pack)) byPack.set(serving.pack, serving);
  }
  if (byPack.size === 0) {
    const serving = requirementsPortFor('ZZ', on);
    byPack.set(serving.pack, serving);
  }
  return [...byPack.values()];
}

export interface RequirementRuleView extends EffectiveRequirement {
  /** `false` for the Organization's own requirement it switched off (shown, not in force). */
  readonly active: boolean;
}

export interface RequirementRulesView {
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly requirements: readonly RequirementRuleView[];
}

/** The requirements in force for a Legal Entity's pack (default: the Organization's main country), with the Organization's switched-off ones. */
export const documentRequirementRules = defineQuery('people.documentRequirementRules', async (ctx, input: { legalEntityId?: Id | null }): Promise<RequirementRulesView> => {
  const today = requirementsToday(ctx);
  const country = input.legalEntityId ? (await getLegalEntity(ctx, { id: input.legalEntityId })).country : await defaultCountry(ctx);
  const { serving, requirements } = await effectiveRequirements(ctx, country ?? 'ZZ', today);
  const rows = await requirementRows(ctx);
  const inactive = rows.filter(row => row.source === 'organization' && !row.active).map((row): RequirementRuleView => ({
    key: `organization:${row.id}`,
    rowId: row.id,
    rowVersion: row.version,
    source: 'organization',
    pack: null,
    packKey: null,
    type: row.typeCode,
    predicates: row.predicates,
    trigger: row.trigger,
    severity: row.severity,
    dueDays: row.dueDays,
    justification: row.justification,
    heldOutside: null,
    active: false,
  }));
  return { pack: serving.pack, recordsOnly: serving.recordsOnly, requirements: [...requirements.map(item => ({ ...item, active: true })), ...inactive] };
});

/** The Organization's own requirement, new or edited. */
export interface OwnRequirementInput {
  readonly source: 'organization';
  /** The requirement to edit; a new one otherwise. */
  readonly id?: Id | null;
  readonly type: string;
  readonly predicates: readonly Predicate[];
  readonly trigger: Trigger;
  readonly severity: Severity;
  readonly dueDays: number;
  readonly justification?: string | null;
  /** Default `true`; `false` switches the requirement off without losing it. */
  readonly active?: boolean;
}

/** The mark on a pack requirement: held outside Huvela with a reason, or (`null`) back in Huvela. */
export interface PackMarkInput {
  readonly source: 'pack';
  readonly packKey: string;
  readonly heldOutsideReason: string | null;
}

export type SaveDocumentRequirementInput = OwnRequirementInput | PackMarkInput;

const MAX_TEXT = 1000;

async function checkOwn(ctx: OperationContext, input: OwnRequirementInput, on: LocalDate): Promise<{ justification: string | null }> {
  const type = input.type?.trim();
  if (!type) throw refuse('invalid_input', 'type_required', ['type']);
  const catalog = await catalogItems(ctx, { kind: documentType.key, on });
  if (!catalog.items.some(item => item.code === type)) throw refuse('invalid_input', 'unknown_type', ['type']);
  const problem = [...checkPredicates(input.predicates ?? []), ...checkTrigger(input.trigger)][0];
  if (problem) throw refuse('invalid_input', problem.rule, problem.path);
  if (!(SEVERITIES as readonly string[]).includes(input.severity)) throw refuse('invalid_input', 'severity', ['severity']);
  if (!Number.isInteger(input.dueDays) || input.dueDays < 0 || input.dueDays > 365) throw refuse('invalid_input', 'due_days', ['dueDays']);
  const justification = input.justification?.trim() || null;
  if (justification !== null && justification.length > MAX_TEXT) throw refuse('invalid_input', 'justification_too_long', ['justification']);
  for (const serving of await packsInUse(ctx, on)) {
    const restriction = restrictionOf(serving.port, type);
    if (restriction === 'forbidden') throw refuse('domain_rule_violated', 'type_forbidden', ['type'], { pack: serving.pack });
    if (restriction === 'needs_justification') {
      if (justification === null) throw refuse('domain_rule_violated', 'justification_required', ['justification']);
      if (!input.predicates.some(predicate => predicate.kind === 'job')) throw refuse('domain_rule_violated', 'justification_job_required', ['predicates']);
    }
  }
  return { justification };
}

/**
 * Saves a requirement: the Organization's own (new, or edited with its version), or the mark on a
 * pack requirement (send the mark's version, `0` when there is none). Returns the requirement as it
 * is in force for the Organization's main pack, or the Organization's row when it is switched off.
 */
export const saveDocumentRequirement = defineCommand('people.saveDocumentRequirement', async (ctx, input: SaveDocumentRequirementInput): Promise<RequirementRuleView> => {
  if (!ctx.can(CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: CONFIGURE } });
  return storeRequirement(ctx, input);
});

/** Checks and writes a requirement inside a command that checked the Permission (the command above, the demo); records the audit event. */
export async function storeRequirement(ctx: CommandContext, input: SaveDocumentRequirementInput): Promise<RequirementRuleView> {
  const today = requirementsToday(ctx);
  if (input.source === 'pack') return saveMark(ctx, input, today);
  const { justification } = await checkOwn(ctx, input, today);
  const values = {
    typeCode: input.type.trim(),
    predicates: input.predicates,
    trigger: input.trigger,
    severity: input.severity,
    dueDays: input.dueDays,
    justification,
    active: input.active ?? true,
  };
  let row: RequirementRow;
  if (input.id) {
    const [current] = await ctx.tx.select().from(peopleDocumentRequirement)
      .where(and(eq(peopleDocumentRequirement.organizationId, ctx.organization.id), eq(peopleDocumentRequirement.id, input.id)))
      .for('update');
    if (!current || current.source !== 'organization') throw notFound('document_requirement');
    ctx.expectVersion(current.version);
    const [updated] = await ctx.tx.update(peopleDocumentRequirement).set({ ...values, version: current.version + 1 }).where(eq(peopleDocumentRequirement.id, current.id)).returning();
    row = updated!;
    await recordAuditEvent(ctx, {
      action: 'people.document_requirement.changed',
      subject: { kind: documentRequirementKind, id: row.id },
      changes: [{
        table: peopleDocumentRequirement,
        id: row.id,
        fields: [
          peopleDocumentRequirement.typeCode,
          peopleDocumentRequirement.predicates,
          peopleDocumentRequirement.trigger,
          { column: peopleDocumentRequirement.severity, from: current.severity, to: values.severity },
          peopleDocumentRequirement.dueDays,
          peopleDocumentRequirement.justification,
          { column: peopleDocumentRequirement.active, from: current.active, to: values.active },
        ],
      }],
    });
  }
  else {
    ctx.expectVersion(0);
    const [inserted] = await ctx.tx.insert(peopleDocumentRequirement).values({ id: newId(), organizationId: ctx.organization.id, source: 'organization', packKey: null, ...values }).returning();
    row = inserted!;
    await recordAuditEvent(ctx, {
      action: 'people.document_requirement.created',
      subject: { kind: documentRequirementKind, id: row.id },
      changes: [{
        table: peopleDocumentRequirement,
        id: row.id,
        fields: [peopleDocumentRequirement.typeCode, peopleDocumentRequirement.predicates, peopleDocumentRequirement.trigger, peopleDocumentRequirement.severity, peopleDocumentRequirement.dueDays, peopleDocumentRequirement.justification],
      }],
    });
  }
  return viewOfRow(row);
}

function viewOfRow(row: RequirementRow): RequirementRuleView {
  return {
    key: `organization:${row.id}`,
    rowId: row.id,
    rowVersion: row.version,
    source: 'organization',
    pack: null,
    packKey: null,
    type: row.typeCode,
    predicates: row.predicates,
    trigger: row.trigger,
    severity: row.severity,
    dueDays: row.dueDays,
    justification: row.justification,
    heldOutside: null,
    active: row.active,
  };
}

async function saveMark(ctx: CommandContext, input: PackMarkInput, today: LocalDate): Promise<RequirementRuleView> {
  const packKey = input.packKey?.trim();
  const declared = (await packsInUse(ctx, today)).flatMap(serving => serving.port.requirements.filter(item => item.key === packKey).map(item => ({ serving, item })))[0];
  if (!packKey || !declared) throw refuse('invalid_input', 'unknown_pack_requirement', ['packKey']);
  const reason = input.heldOutsideReason?.trim() || null;
  if (reason !== null && reason.length > MAX_TEXT) throw refuse('invalid_input', 'reason_too_long', ['heldOutsideReason']);
  const [current] = await ctx.tx.select().from(peopleDocumentRequirement)
    .where(and(eq(peopleDocumentRequirement.organizationId, ctx.organization.id), eq(peopleDocumentRequirement.packKey, packKey)))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  const values = {
    typeCode: declared.item.type,
    predicates: declared.item.predicates,
    trigger: declared.item.trigger,
    severity: declared.item.severity,
    dueDays: declared.item.dueDays,
    heldOutsideReason: reason,
  };
  const [row] = current
    ? await ctx.tx.update(peopleDocumentRequirement).set({ ...values, version: current.version + 1 }).where(eq(peopleDocumentRequirement.id, current.id)).returning()
    : await ctx.tx.insert(peopleDocumentRequirement).values({ id: newId(), organizationId: ctx.organization.id, source: 'pack', packKey, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: reason ? 'people.document_requirement.held_outside' : 'people.document_requirement.held_inside',
    subject: { kind: documentRequirementKind, id: row!.id },
    ...(reason ? { reason } : {}),
    changes: [{ table: peopleDocumentRequirement, id: row!.id, fields: [{ column: peopleDocumentRequirement.heldOutsideReason, from: current?.heldOutsideReason ?? null, to: reason }] }],
  });
  return {
    key: `pack:${declared.serving.pack}:${packKey}`,
    rowId: row!.id,
    rowVersion: row!.version,
    source: 'pack',
    pack: declared.serving.pack,
    packKey,
    type: declared.item.type,
    predicates: declared.item.predicates,
    trigger: declared.item.trigger,
    severity: declared.item.severity,
    dueDays: declared.item.dueDays,
    justification: null,
    heldOutside: reason ? { reason } : null,
    active: true,
  };
}
