/**
 * Requirement Exemptions: HR exempts one relationship from one completeness requirement for one
 * purpose, with a reason and a follow-up date. Completeness then leaves that finding out for that
 * purpose only; the Organization-level "held outside Huvela" stays as it is.
 *
 * - `exemptRequirement(ctx, { relationshipId, requirementKey, purpose, reason, followUpBy })`: the
 *   requirement is named by the key of a finding the relationship has now for the purpose
 *   (`document:<requirement>`, `field:<pack>:<key>`). A finding that is not there, a capability
 *   finding and the primary Identifier are refused: the primary Identifier is never exempted
 *   (ADR 0014 item 2; the CPF at confirmation is among what Brazil never overrides). The
 *   due work `people.exemptionFollowUp` runs on the follow-up date.
 * - `liftExemption(ctx, { exemptionId, reason })`: ends it; the finding comes back. Send the
 *   exemption's version.
 * - `exemptionsOf(ctx, { relationshipIds, purpose? })`: the exemptions in force, for the Hiring
 *   Case's history and the measure "confirmed with exceptions". No access projection: the caller
 *   decides access for its own subject.
 * - On the follow-up date, while the exemption holds, HR gets a one-item Checklist "review the
 *   exemption". Nothing is lifted by itself.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { Id, defineSubjectKind, newId } from '../../../../kernel/ids';
import { type DueWork, cancel, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { getLegalEntity } from '../../../../kernel/structure';
import { instantiateChecklist, openChecklistExists, publishTemplateVersion } from '../../../../kernel/tasks';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { authorizeAboutRelationship } from '../../relationships/core/access';
import { actorOf } from '../../relationships/core/movements';
import { type RelationshipRow, findRelationship } from '../../relationships/core/rows';
import { MANAGE, requirementsToday } from '../documents/kinds';
import { HR_PROFILE } from '../documents/raise';
import type { CompletenessFinding } from './domain/completeness';
import { notFound, refuse } from './errors';
import { CONFIRMATION, computedFindings } from './findings';
import { completenessPurpose } from './ports';
import { peopleRequirementExemption } from './schema';

export const requirementExemptionKind = defineSubjectKind('requirement_exemption');
export const exemptionFollowUpWork = defineWorkKind('people.exemptionFollowUp', z.object({ exemptionId: Id.schema }));
export const EXEMPTION_FOLLOW_UP_TEMPLATE = 'people.exemption_follow_up';

type ExemptionRow = typeof peopleRequirementExemption.$inferSelect;

/** An exemption as its commands and reads return it. */
export interface RequirementExemption {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly requirementKey: string;
  readonly purpose: string;
  readonly reason: string;
  readonly followUpBy: LocalDate;
  /** The Host User who decided it, and when. */
  readonly decidedBy: string;
  readonly decidedAt: Instant;
  readonly liftedAt: Instant | null;
  readonly version: number;
}

const viewOf = (row: ExemptionRow): RequirementExemption => ({
  id: row.id,
  relationshipId: row.relationshipId,
  requirementKey: row.requirementKey,
  purpose: row.purpose,
  reason: row.reason,
  followUpBy: row.followUpBy,
  decidedBy: row.decidedBy,
  decidedAt: row.createdAt,
  liftedAt: row.liftedAt,
  version: row.version,
});

const followUpKey = (exemptionId: Id) => `exemption-follow-up:${exemptionId}`;

/** What can never be exempted: a capability Huvela lacks, and the primary Identifier. */
const exemptable = (finding: CompletenessFinding): boolean =>
  !finding.requirement.key.startsWith('capability:') && finding.requirement.field !== 'primary_identifier';

async function inForce(ctx: OperationContext, relationshipIds: readonly Id[], purpose: string | null): Promise<ExemptionRow[]> {
  if (relationshipIds.length === 0) return [];
  return ctx.tx.select().from(peopleRequirementExemption)
    .where(and(
      eq(peopleRequirementExemption.organizationId, ctx.organization.id),
      inArray(peopleRequirementExemption.relationshipId, [...new Set(relationshipIds)]),
      isNull(peopleRequirementExemption.liftedAt),
      ...(purpose === null ? [] : [eq(peopleRequirementExemption.purpose, purpose)]),
    ))
    .orderBy(asc(peopleRequirementExemption.createdAt));
}

/** The requirement keys exempted for a purpose, by relationship: what completeness leaves out. */
export async function exemptedKeys(ctx: OperationContext, relationshipIds: readonly Id[], purpose: string): Promise<ReadonlyMap<Id, ReadonlySet<string>>> {
  const out = new Map<Id, Set<string>>();
  for (const row of await inForce(ctx, relationshipIds, purpose)) {
    const keys = out.get(row.relationshipId) ?? new Set<string>();
    keys.add(row.requirementKey);
    out.set(row.relationshipId, keys);
  }
  return out;
}

export interface ExemptRequirementInput {
  readonly relationshipId: Id;
  /** The key of a finding the relationship has now for the purpose. */
  readonly requirementKey: string;
  /** `confirmation`, or a purpose another area registered. */
  readonly purpose: string;
  readonly reason: string;
  /** After today. */
  readonly followUpBy: LocalDate;
}

/**
 * Exempts a relationship from one requirement for one purpose (HR, `huvela.people.manage` over the
 * relationship with `employment`). Completeness leaves the finding out for that purpose only, and
 * the follow-up date raises due work.
 */
export const exemptRequirement = defineCommand('people.exemptRequirement', async (ctx, input: ExemptRequirementInput): Promise<RequirementExemption> => {
  const relationship = await findRelationship(ctx, input.relationshipId, { lock: true });
  await authorizeAboutRelationship(ctx, { capability: MANAGE, relationship, classes: ['employment'] });
  return recordExemption(ctx, relationship, input);
});

/** Records an exemption the caller authorized (the command above, the demo), with every rule of the command. */
export async function recordExemption(ctx: CommandContext, relationship: RelationshipRow, input: Omit<ExemptRequirementInput, 'relationshipId'>): Promise<RequirementExemption> {
  if (relationship.recordState === 'cancelled') throw refuse('domain_rule_violated', 'relationship_cancelled');
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const purpose = input.purpose?.trim() ?? '';
  if (purpose !== CONFIRMATION && !completenessPurpose(purpose)) throw refuse('invalid_input', 'unknown_purpose', ['purpose']);
  const today = requirementsToday(ctx);
  const followUpBy = LocalDate.parse(input.followUpBy);
  if (LocalDate.compare(followUpBy, today) <= 0) throw refuse('invalid_input', 'follow_up_not_ahead', ['followUpBy']);

  const date = LocalDate.max(relationship.startDate, today);
  const findings = (await computedFindings(ctx, { relationshipIds: [relationship.id], purpose, date })).get(relationship.id) ?? [];
  const finding = findings.find(item => item.requirement.key === input.requirementKey);
  if (!finding) throw refuse('domain_rule_violated', 'nothing_to_exempt', ['requirementKey']);
  if (!exemptable(finding)) throw refuse('domain_rule_violated', 'never_exempted', ['requirementKey']);
  if ((await inForce(ctx, [relationship.id], purpose)).some(row => row.requirementKey === finding.requirement.key)) {
    throw refuse('domain_rule_violated', 'already_exempted', ['requirementKey']);
  }

  const id = newId();
  const [row] = await ctx.tx.insert(peopleRequirementExemption).values({
    id,
    organizationId: ctx.organization.id,
    relationshipId: relationship.id,
    requirementKey: finding.requirement.key,
    purpose,
    reason,
    followUpBy,
    decidedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.requirement_exemption.granted',
    subject: { kind: requirementExemptionKind, id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
    reason,
    changes: [{
      table: peopleRequirementExemption,
      id,
      fields: [
        { column: peopleRequirementExemption.requirementKey, to: finding.requirement.key },
        { column: peopleRequirementExemption.purpose, to: purpose },
        { column: peopleRequirementExemption.followUpBy, to: followUpBy },
      ],
    }],
  });
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  await schedule(ctx, exemptionFollowUpWork, {
    subject: { kind: requirementExemptionKind, id },
    key: followUpKey(id),
    due: { date: followUpBy, timeZone: entity.timeZone },
    payload: { exemptionId: id },
  });
  return viewOf(row!);
}

async function findExemption(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ExemptionRow> {
  const query = ctx.tx.select().from(peopleRequirementExemption)
    .where(and(eq(peopleRequirementExemption.organizationId, ctx.organization.id), eq(peopleRequirementExemption.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('requirement_exemption');
  return row;
}

export interface LiftExemptionInput {
  readonly exemptionId: Id;
  readonly reason: string;
}

/** Ends an exemption: the finding counts again for its purpose. Send the exemption's version. */
export const liftExemption = defineCommand('people.liftExemption', async (ctx, input: LiftExemptionInput): Promise<RequirementExemption> => {
  const row = await findExemption(ctx, input.exemptionId, { lock: true });
  const relationship = await findRelationship(ctx, row.relationshipId);
  await authorizeAboutRelationship(ctx, { capability: MANAGE, relationship, classes: ['employment'] });
  ctx.expectVersion(row.version);
  if (row.liftedAt !== null) throw refuse('domain_rule_violated', 'already_lifted');
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const [lifted] = await ctx.tx.update(peopleRequirementExemption)
    .set({ liftedAt: ctx.clock.now(), liftedBy: actorOf(ctx), liftReason: reason, version: row.version + 1 })
    .where(and(eq(peopleRequirementExemption.organizationId, ctx.organization.id), eq(peopleRequirementExemption.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'people.requirement_exemption.lifted',
    subject: { kind: requirementExemptionKind, id: row.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
    reason,
    changes: [{ table: peopleRequirementExemption, id: row.id, fields: [peopleRequirementExemption.liftedAt] }],
  });
  await cancel(ctx, exemptionFollowUpWork, { key: followUpKey(row.id) });
  return viewOf(lifted!);
});

/** The exemptions in force of many relationships (for one purpose, or every purpose), oldest first; an id without any gets no entry. */
export async function exemptionsIn(ctx: OperationContext, input: { relationshipIds: readonly Id[]; purpose?: string | null }): Promise<Map<Id, RequirementExemption[]>> {
  const out = new Map<Id, RequirementExemption[]>();
  for (const row of await inForce(ctx, input.relationshipIds, input.purpose?.trim() || null)) {
    const list = out.get(row.relationshipId) ?? [];
    list.push(viewOf(row));
    out.set(row.relationshipId, list);
  }
  return out;
}

/** The stable read of `exemptionsIn`, for other areas. */
export const exemptionsOf = defineQuery('people.exemptionsOf', async (ctx, input: { relationshipIds: readonly Id[]; purpose?: string | null }): Promise<ReadonlyMap<Id, readonly RequirementExemption[]>> =>
  exemptionsIn(ctx, input),
);

async function followUpTemplate(ctx: CommandContext): Promise<Id> {
  const version = await publishTemplateVersion(ctx, {
    key: EXEMPTION_FOLLOW_UP_TEMPLATE,
    name: 'Review a requirement exemption',
    nameKey: 'huvela.people.requirements_completeness.tasks.exemption_follow_up',
    definition: {
      items: [{
        key: 'review_exemption',
        title: 'Review the exemption: keep it, or lift it and ask for what is missing',
        titleKey: 'huvela.people.requirements_completeness.tasks.review_exemption',
        owner: { kind: 'profile_holders', profile: HR_PROFILE, dataClass: 'employment' },
        due: { kind: 'relative', amount: 5, unit: 'calendar_days', direction: 'after' },
        evidence: { kind: 'confirmation' },
      }],
      fallback: { kind: 'profile_holders', profile: HR_PROFILE },
    },
  });
  return version.id;
}

/** On the follow-up date: HR's Task to review the exemption, while it holds and none is open. */
export async function onExemptionFollowUp(ctx: CommandContext, work: DueWork<{ exemptionId: Id }>): Promise<void> {
  const row = await findExemption(ctx, work.payload.exemptionId).catch(() => null);
  if (!row || row.liftedAt !== null) return;
  const relationship = await findRelationship(ctx, row.relationshipId).catch(() => null);
  if (!relationship || relationship.recordState === 'cancelled') return;
  const subject = { kind: requirementExemptionKind, id: row.id };
  if (await openChecklistExists(ctx, { templateKey: EXEMPTION_FOLLOW_UP_TEMPLATE, subject })) return;
  await instantiateChecklist(ctx, {
    templateVersionId: await followUpTemplate(ctx),
    anchor: row.followUpBy,
    // The tasks kernel resolves a relationship through the people port, which knows confirmed ones only.
    subject: { ...subject, personId: relationship.personId, legalEntityId: relationship.legalEntityId, ...(relationship.recordState === 'confirmed' ? { relationshipId: relationship.id } : {}) },
  });
  await recordAuditEvent(ctx, {
    action: 'people.requirement_exemption.follow_up_opened',
    subject: { kind: requirementExemptionKind, id: row.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
  });
}
