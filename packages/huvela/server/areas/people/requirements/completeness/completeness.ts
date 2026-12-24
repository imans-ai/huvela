/**
 * Record Completeness: one computed answer to "what is missing for this purpose", never stored,
 * batched.
 *
 * - `completeness(ctx, { relationshipIds, purpose, date })`: the stable read. For `confirmation`
 *   the findings come from the same requirement set the documents group evaluates (document
 *   requirements of every trigger) plus the pack's required fields, plus a finding when the pack
 *   has no `people.requirements` of its own; other purposes come from the area that registered
 *   them, and an unregistered purpose is itself a finding. No access projection: the caller decides
 *   access for its own subject.
 * - `completenessOf(ctx, { personId, purpose?, on? })`: the Person Record and "My record": the
 *   findings of the Person's relationships the viewer reaches, document findings only for types
 *   whose Data Class the viewer's rule allows.
 * - `teamCompleteness(ctx, {})`: "My team": for each current report the manager reaches, how many
 *   findings block and how many warn, never which documents.
 * - `confirmationCheck`: what the relationship core runs before confirming a draft; a `block`
 *   finding refuses the confirmation with the count.
 *
 * Every read leaves out the findings a Requirement Exemption in force removes for its purpose
 * (`./exemptions.ts`); HR's view of a Person lists those exemptions beside the findings.
 */
import { and, eq, gte, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { type CommandContext, type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { relationshipPopulation } from '../../relationships/core/access';
import type { ConfirmationCheck, ConfirmationSubject } from '../../relationships/core/ports';
import { peopleRelationship } from '../../relationships/core/schema';
import { reachedRelationships } from '../documents/access';
import { evaluateRequirements } from '../documents/evaluation';
import { refuse } from '../documents/errors';
import { SELF, TEAM, VIEW, requirementsToday } from '../documents/kinds';
import { type CompletenessFinding, blocking } from './domain/completeness';
import { type RequirementExemption, exemptedKeys, exemptionsIn } from './exemptions';
import { CONFIRMATION, computedFindings } from './findings';

export { CONFIRMATION };

/**
 * The findings of many relationships for a purpose on a date, without the ones an exemption in
 * force removes for that purpose; an unknown id gets no entry.
 */
export async function findingsOf(ctx: OperationContext, input: { relationshipIds: readonly Id[]; purpose: string; date: LocalDate }): Promise<Map<Id, CompletenessFinding[]>> {
  const computed = await computedFindings(ctx, input);
  if (computed.size === 0) return computed;
  const exempted = await exemptedKeys(ctx, [...computed.keys()], input.purpose);
  if (exempted.size === 0) return computed;
  const out = new Map<Id, CompletenessFinding[]>();
  for (const [id, findings] of computed) {
    const keys = exempted.get(id);
    out.set(id, keys ? findings.filter(finding => !keys.has(finding.requirement.key)) : findings);
  }
  return out;
}

/**
 * The completeness of many relationships for a purpose on a date: findings `{ requirement, status,
 * severity, source, blocks, fix }`, computed at read time. A stable read for other areas.
 */
export const completeness = defineQuery('people.completeness', async (ctx, input: { relationshipIds: readonly Id[]; purpose: string; date: LocalDate }): Promise<ReadonlyMap<Id, readonly CompletenessFinding[]>> =>
  findingsOf(ctx, input),
);

/** The findings of one relationship of a Person, as a screen shows them. */
export interface RelationshipCompleteness {
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
  readonly findings: readonly CompletenessFinding[];
  readonly blocking: number;
  /** The exemptions in force for the purpose, shown to HR; empty on the person's own view. */
  readonly exemptions: readonly ExemptionEntry[];
}

/** An exemption with the copy key of the requirement it is about (`null` once nothing would be missing anyway). */
export interface ExemptionEntry extends RequirementExemption {
  readonly labelKey: string | null;
}

export interface PersonCompletenessView {
  /** `null` when the viewer asked for their own and is linked to no Person. */
  readonly personId: Id | null;
  readonly purpose: string;
  readonly on: LocalDate;
  readonly self: boolean;
  readonly relationships: readonly RelationshipCompleteness[];
}

/**
 * The completeness of a Person's relationships the viewer reaches (their own under the self rule,
 * others' under `huvela.people.view`), drafts included; a document finding is shown only when the
 * viewer's rule allows its type's Data Class.
 */
export const completenessOf = defineQuery('people.completenessOf', async (ctx, input: { personId?: Id | null; purpose?: string | null; on?: LocalDate | null }): Promise<PersonCompletenessView> => {
  const purpose = input.purpose?.trim() || CONFIRMATION;
  const on = input.on ? LocalDate.parse(input.on) : requirementsToday(ctx);
  const linked = await linkedPersonOf(ctx);
  const personId = input.personId ?? linked;
  if (personId === null) return { personId: null, purpose, on, self: true, relationships: [] };
  const self = linked === personId;
  const viewing = self && !ctx.can(VIEW);
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), inArray(peopleRelationship.recordState, ['draft', 'confirmed'])));
  const ids = rows.map(row => row.id);
  const evaluated = await evaluateRequirements(ctx, { relationshipIds: ids, date: on });
  const classOf = new Map<string, string>();
  for (const item of evaluated.values()) for (const status of item.statuses) classOf.set(status.key, status.dataClass);
  const reached = await reachedRelationships(ctx, {
    capability: viewing ? SELF : VIEW,
    personId,
    relationshipIds: ids,
    classes: [...new Set([...evaluated.values()].flatMap(item => item.statuses.map(status => status.dataClass)))],
    ...(viewing ? { selfOnly: true } : {}),
  });
  const reachedIds = reached.map(item => item.id);
  const computed = await computedFindings(ctx, { relationshipIds: reachedIds, purpose, date: on });
  const exemptions = await exemptionsIn(ctx, { relationshipIds: reachedIds, purpose });
  const relationships = reached.map((item): RelationshipCompleteness => {
    const allowed = (key: string) => {
      if (!key.startsWith('document:')) return true;
      const dataClass = classOf.get(key.slice('document:'.length));
      return dataClass === undefined || (item.classes as ReadonlySet<string>).has(dataClass);
    };
    const all = (computed.get(item.id) ?? []).filter(finding => allowed(finding.requirement.key));
    const exempt = (exemptions.get(item.id) ?? []).filter(exemption => allowed(exemption.requirementKey));
    const keys = new Set(exempt.map(exemption => exemption.requirementKey));
    const shown = all.filter(finding => !keys.has(finding.requirement.key));
    const entries = viewing
      ? []
      : exempt.map((exemption): ExemptionEntry => ({ ...exemption, labelKey: all.find(finding => finding.requirement.key === exemption.requirementKey)?.requirement.labelKey ?? null }));
    return { relationshipId: item.id, legalEntityId: item.legalEntityId, findings: shown, blocking: blocking(shown).length, exemptions: entries };
  });
  return { personId, purpose, on, self, relationships };
});

/** A report's completeness as a manager sees it: counts only. */
export interface TeamFlag {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly blocking: number;
  readonly warnings: number;
}

/**
 * For "My team": each current report the manager reaches under `huvela.team.use` (never the
 * manager's own relationships), with
 * how many findings block and how many warn for the confirmation set. Never a document type, a
 * Document or its content.
 */
export const teamCompleteness = defineQuery('people.teamCompleteness', async (ctx, _input: Record<string, never>): Promise<readonly TeamFlag[]> => {
  const today = requirementsToday(ctx);
  const linked = await linkedPersonOf(ctx);
  if (linked === null) return [];
  const reached = await relationshipPopulation(ctx, TEAM);
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.recordState, 'confirmed'),
      ne(peopleRelationship.personId, linked),
      or(isNull(peopleRelationship.endDate), gte(peopleRelationship.endDate, today)),
      sql`${reached}`,
    ));
  const findings = await findingsOf(ctx, { relationshipIds: rows.map(row => row.id), purpose: CONFIRMATION, date: today });
  return rows.map((row) => {
    const own = (findings.get(row.id) ?? []).filter(finding => finding.source !== 'area');
    const blocks = blocking(own).length;
    return { relationshipId: row.id, personId: row.personId, blocking: blocks, warnings: own.length - blocks };
  }).filter(flag => flag.blocking + flag.warnings > 0);
});

/** Refuses a confirmation that a `block` finding of the confirmation set stops. */
export const confirmationCheck: ConfirmationCheck = {
  id: 'requirements-completeness.confirmation',
  async check(ctx: CommandContext, subject: ConfirmationSubject) {
    const date = LocalDate.compare(subject.start, requirementsToday(ctx)) > 0 ? subject.start : requirementsToday(ctx);
    const findings = (await findingsOf(ctx, { relationshipIds: [subject.relationshipId], purpose: CONFIRMATION, date })).get(subject.relationshipId) ?? [];
    const blocks = blocking(findings);
    if (blocks.length > 0) throw refuse('domain_rule_violated', 'confirmation_incomplete', ['completeness'], { count: blocks.length });
  },
};
