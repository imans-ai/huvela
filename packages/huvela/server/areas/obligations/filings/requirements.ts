/**
 * Filing Requirements and their revisions (ADR 0053).
 *
 * A Filing Requirement is the filing side of an Obligation of kind `filing`: it opens with the
 * Obligation (`openRequirement`, called by the register) and gets its first revision at once. A
 * revision is immutable and, in the first release, always a **Fact Notice**: the facts the event
 * needs, built by the pack's builder from what Huvela holds (read through the owning areas' entry
 * points on the fact date), with what is missing and the pins it used. Nothing is transmitted.
 *
 * Preparation: `draft` while the layout is beyond the pack's coverage; `blocked` while a required
 * fact is missing or a predecessor's history is unknown (an External Filing Record clears it);
 * `ready` otherwise; `approved` once a filing package containing it is approved. A new revision
 * (`rebuildRevision`, after the source was corrected) supersedes the previous one in preparation.
 */
import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { basePay } from '../../pay';
import { civilIdentity, identifiersOf, facts as relationshipFacts } from '../../people';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import type { Filer } from '../definitions/domain/definitions';
import { filerAssignmentOf } from '../definitions/filers';
import { notFound, refuse } from '../register/errors';
import { OBLIGATIONS_MANAGE, actorId, filingRequirementKind } from '../register/kinds';
import { obligationsObligation } from '../register/schema';
import { obligationsExternalFiling } from '../responses/schema';
import { authorizeObligationWrite } from '../register/access';
import { type FactNotice, type RevisionAction, canonical, preparationOf } from './domain/filing';
import { type FilingFacts, type ObligationFilingsPort, obligationFilingsPort } from './ports';
import { type RevisionPins, obligationsFilingRequirement, obligationsFilingRevision } from './schema';

type ObligationRow = typeof obligationsObligation.$inferSelect;
type RequirementRow = typeof obligationsFilingRequirement.$inferSelect;

type FilingBuilder = (ctx: OperationContext, input: { subjectId: Id; eventType: string; factDate: LocalDate; layout: string }) => Promise<FactNotice | null>;
const producerBuilders = new Map<string, FilingBuilder>();

/** A filing producer can compose its own authoritative source projections in the composition root. */
export function registerFilingBuilder(producer: string, build: FilingBuilder) {
  producerBuilders.set(producer, build);
  return () => {
    if (producerBuilders.get(producer) === build) producerBuilders.delete(producer);
  };
}

/** The pack's filings port for a country on a date, or `null` (records only). */
export function filingsPortOf(country: string, date: LocalDate): ObligationFilingsPort | null {
  try {
    return portFor({ country }, obligationFilingsPort, date);
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return null;
    throw error;
  }
}

/**
 * The worker's civil identity and identifiers on the fact date, through the people area's access;
 * `null` when the reader (a job, a viewer without `personal_identity`) may not see them: the notice
 * then lists them as missing and the filer completes them.
 */
async function personFacts(ctx: OperationContext, personId: Id, on: LocalDate): Promise<FilingFacts['person']> {
  try {
    const identity = await civilIdentity(ctx, { personId, on });
    const identifiers = await identifiersOf(ctx, { personId, on });
    const current = 'rowId' in identity.current ? identity.current : null;
    return {
      legalName: current?.legalName ?? null,
      birthDate: current?.birthDate ?? null,
      identifiers: Object.fromEntries(identifiers.items.flatMap(item => (item.value ? [[item.scheme, item.value]] : []))),
    };
  }
  catch (error) {
    if (HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access') || HuvelaError.is(error, 'not_found')) return null;
    throw error;
  }
}

/** The facts a builder is given, read through the owning areas on the fact date. */
async function gatherFacts(ctx: OperationContext, obligation: ObligationRow, eventType: string, factDate: LocalDate): Promise<{ facts: FilingFacts; readings: Record<string, string | null> }> {
  const entity = await getLegalEntity(ctx, { id: obligation.legalEntityId });
  const groups: Record<string, Readonly<Record<string, unknown>>> = {};
  const readings: Record<string, string | null> = {};
  let relationshipKind: string | null = null;
  let registrationNumber: string | null = null;
  let pay: FilingFacts['basePay'] = null;
  let person: FilingFacts['person'] = null;
  if (obligation.personId) person = await personFacts(ctx, obligation.personId, factDate);
  if (obligation.relationshipId) {
    const view = await relationshipFacts(ctx, { relationshipId: obligation.relationshipId, date: factDate }).catch((error: unknown) => {
      if (HuvelaError.is(error, 'not_found')) return null;
      throw error;
    });
    if (view) {
      relationshipKind = view.kind;
      registrationNumber = view.registrationNumber;
      for (const [group, reading] of Object.entries(view.groups)) {
        if (reading.state === 'known') groups[group] = reading.value as Readonly<Record<string, unknown>>;
        readings[`people.${group}`] = view.revisions[group] ?? null;
      }
      const pays = await basePay(ctx, { relationshipId: obligation.relationshipId, date: factDate });
      if (pays.state === 'known') {
        pay = { amount: pays.value.amount, currency: pays.value.currency, payUnit: pays.value.payUnit };
        readings['pay.base_pay'] = pays.id;
      }
    }
  }
  return {
    facts: {
      eventType,
      factDate,
      relationshipKind,
      registrationNumber,
      legalEntity: { name: entity.legalName, taxId: entity.taxId, country: entity.country },
      groups,
      person,
      basePay: pay,
      params: obligation.params,
    },
    readings,
  };
}

/**
 * Whether every predecessor of an event is on file for the subject: an accepted requirement in
 * Huvela, or an External Filing Record. Table events (S-1000…) are on file per Legal Entity; the
 * others per relationship.
 */
async function predecessorsKnown(ctx: OperationContext, port: ObligationFilingsPort, obligation: ObligationRow, eventType: string): Promise<{ known: boolean; missing: string[] }> {
  const missing: string[] = [];
  for (const predecessor of port.predecessors(eventType)) {
    const family = port.eventTypes.find(item => item.code === predecessor)?.family ?? 'non_periodic';
    const perEntity = family === 'tables';
    const accepted = await ctx.tx.select({ id: obligationsFilingRequirement.id })
      .from(obligationsFilingRequirement)
      .innerJoin(obligationsObligation, and(eq(obligationsObligation.organizationId, obligationsFilingRequirement.organizationId), eq(obligationsObligation.id, obligationsFilingRequirement.obligationId)))
      .where(and(
        eq(obligationsFilingRequirement.organizationId, ctx.organization.id),
        eq(obligationsFilingRequirement.eventType, predecessor),
        eq(obligationsFilingRequirement.authority, 'accepted'),
        eq(obligationsObligation.legalEntityId, obligation.legalEntityId),
        ...(perEntity || !obligation.relationshipId ? [] : [eq(obligationsObligation.relationshipId, obligation.relationshipId)]),
      ))
      .limit(1);
    if (accepted.length > 0) continue;
    const external = await ctx.tx.select({ id: obligationsExternalFiling.id }).from(obligationsExternalFiling)
      .where(and(
        eq(obligationsExternalFiling.organizationId, ctx.organization.id),
        eq(obligationsExternalFiling.environment, 'production'),
        eq(obligationsExternalFiling.eventType, predecessor),
        eq(obligationsExternalFiling.legalEntityId, obligation.legalEntityId),
        ...(perEntity || !obligation.relationshipId ? [] : [eq(obligationsExternalFiling.relationshipId, obligation.relationshipId)]),
      ))
      .limit(1);
    if (external.length === 0) missing.push(predecessor);
  }
  return { known: missing.length === 0, missing };
}

const hashOf = (notice: FactNotice) => `sha256:${createHash('sha256').update(canonical(notice)).digest('hex')}`;

/** Builds and stores the next revision of a requirement, and sets its preparation from it. */
async function buildRevision(ctx: CommandContext, requirement: RequirementRow, obligation: ObligationRow, input: { action: RevisionAction; citesReceipt: string | null; stale: boolean }): Promise<RequirementRow> {
  const entity = await getLegalEntity(ctx, { id: obligation.legalEntityId });
  const port = filingsPortOf(entity.country, requirement.factDate);
  const layout = port?.layout(requirement.factDate) ?? null;
  const builder = producerBuilders.get(obligation.producer);
  let readings: RevisionPins['readings'] = {};
  let built: FactNotice | null = null;
  if (builder) {
    if (ctx.actor.kind !== 'machine' || ctx.actor.actsAsUserId || !ctx.actor.principalId.startsWith('job:')) throw new HuvelaError('no_access');
    built = await builder(ctx, { subjectId: obligation.subjectId, eventType: requirement.eventType, factDate: requirement.factDate, layout: layout?.status === 'found' ? layout.layout : '' });
  }
  else {
    const gathered = await gatherFacts(ctx, obligation, requirement.eventType, requirement.factDate);
    readings = gathered.readings;
    built = port?.build(gathered.facts) ?? null;
  }
  const notice: FactNotice = built ?? { eventType: requirement.eventType, layout: layout?.status === 'found' ? layout.layout : '', fields: [], missing: [], notes: ['huvela.obligations.filings.notes.no_builder'] };
  const predecessors = port ? await predecessorsKnown(ctx, port, obligation, requirement.eventType) : { known: true, missing: [] };
  const notes = [...notice.notes, ...predecessors.missing.map(code => `huvela.obligations.filings.notes.predecessor_unknown:${code}`)];
  const stale = input.stale || layout?.status === 'stale';
  const prepared = built === null && !stale
    ? { state: 'blocked' as const, blockedReason: 'no_builder' as const }
    : preparationOf({ missing: notice.missing, predecessorsKnown: predecessors.known, stale });
  const [last] = await ctx.tx.select({ number: obligationsFilingRevision.number, eventIdentifier: obligationsFilingRevision.eventIdentifier, payloadHash: obligationsFilingRevision.payloadHash })
    .from(obligationsFilingRevision)
    .where(and(eq(obligationsFilingRevision.organizationId, ctx.organization.id), eq(obligationsFilingRevision.requirementId, requirement.id)))
    .orderBy(desc(obligationsFilingRevision.number))
    .limit(1);
  const payload: FactNotice = { ...notice, notes };
  const payloadHash = hashOf(payload);
  const pins: RevisionPins = {
    layout: layout?.status === 'found' ? layout.layout : null,
    layoutPin: layout?.status === 'found' ? layout.pin : null,
    packRelease: layout?.status === 'found' ? layout.pin.release : null,
    filer: requirement.filer,
    readings,
  };
  // The same content as the last revision is not a new revision: a retry reuses its identifier.
  if (!last || last.payloadHash !== payloadHash || input.action !== 'original') {
    const [revision] = await ctx.tx.insert(obligationsFilingRevision).values({
      organizationId: ctx.organization.id,
      requirementId: requirement.id,
      number: (last?.number ?? 0) + 1,
      content: 'fact_notice',
      action: input.action,
      payload,
      citesReceipt: input.citesReceipt,
      validation: { missing: payload.missing, notes },
      pins,
      payloadHash,
      eventIdentifier: `${requirement.eventType}:${requirement.id}:${(last?.number ?? 0) + 1}`,
      builtBy: actorId(ctx),
      builtAt: ctx.clock.now(),
    }).returning();
    await recordAuditEvent(ctx, {
      action: 'obligations.filing_revision.built',
      subject: { kind: filingRequirementKind, id: requirement.id, legalEntityId: obligation.legalEntityId, ...(obligation.personId ? { personId: obligation.personId } : {}), ...(obligation.relationshipId ? { employmentRelationshipId: obligation.relationshipId } : {}) },
      changes: [{ table: obligationsFilingRevision, id: revision!.id, fields: [obligationsFilingRevision.number, obligationsFilingRevision.action, obligationsFilingRevision.payloadHash] }],
    });
  }
  const [updated] = await ctx.tx.update(obligationsFilingRequirement)
    .set({
      preparation: prepared.state,
      blockedReason: prepared.blockedReason,
      // A new revision goes out again: a rectification or exclusion is dispatched on its own.
      ...(input.action === 'original' ? {} : { dispatch: 'pending' as const, authority: 'unknown' as const }),
      version: requirement.version + 1,
      updatedAt: ctx.clock.now(),
    })
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirement.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'obligations.filing_requirement.prepared',
    subject: { kind: filingRequirementKind, id: requirement.id, legalEntityId: obligation.legalEntityId },
    changes: [{ table: obligationsFilingRequirement, id: requirement.id, fields: [obligationsFilingRequirement.preparation, obligationsFilingRequirement.blockedReason] }],
  });
  return updated!;
}

/** Rebuilds an undispatched, unapproved notice when one producer projection changed. */
export async function refreshProducerNotice(ctx: CommandContext, obligation: ObligationRow) {
  if (!producerBuilders.has(obligation.producer)) return;
  const r = obligationsFilingRequirement;
  const [requirement] = await ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.obligationId, obligation.id))).for('update');
  if (requirement?.mark === null && requirement.dispatch === 'pending' && requirement.preparation !== 'approved') await buildRevision(ctx, requirement, obligation, { action: 'original', citesReceipt: null, stale: false });
}

/** Opens the requirement of a filing Obligation and builds its first Fact Notice. Called by the register. */
export async function openRequirement(ctx: CommandContext, input: { obligation: ObligationRow; eventType: string; eventFamily: string; factDate: LocalDate; filer: Filer; stale: boolean }): Promise<void> {
  const assignment = await filerAssignmentOf(ctx, { legalEntityId: input.obligation.legalEntityId, filingFamily: input.eventFamily, eventType: input.eventType, date: input.factDate });
  const [requirement] = await ctx.tx.insert(obligationsFilingRequirement).values({
    organizationId: ctx.organization.id,
    obligationId: input.obligation.id,
    eventType: input.eventType,
    eventFamily: input.eventFamily,
    factDate: input.factDate,
    ...assignment,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'obligations.filing_requirement.opened',
    subject: { kind: filingRequirementKind, id: requirement!.id, legalEntityId: input.obligation.legalEntityId },
    changes: [{ table: obligationsFilingRequirement, id: requirement!.id, fields: [obligationsFilingRequirement.eventType, obligationsFilingRequirement.filer] }],
  });
  await buildRevision(ctx, requirement!, input.obligation, { action: 'original', citesReceipt: null, stale: input.stale });
}

/**
 * Marks the requirement of a cancelled Obligation `not_required` (its trigger was reversed). One
 * already dispatched keeps its mark open for a person: its exclusion is a rectification decision.
 */
export async function cancelRequirement(ctx: CommandContext, obligationId: Id): Promise<void> {
  const [requirement] = await ctx.tx.select().from(obligationsFilingRequirement)
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.obligationId, obligationId)))
    .limit(1);
  if (!requirement || requirement.mark !== null) return;
  await ctx.tx.update(obligationsFilingRequirement)
    .set({ mark: 'not_required', version: requirement.version + 1, updatedAt: ctx.clock.now() })
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirement.id)));
  await recordAuditEvent(ctx, {
    action: 'obligations.filing_requirement.not_required',
    subject: { kind: filingRequirementKind, id: requirement.id },
    reason: 'trigger_reversed',
    changes: [{ table: obligationsFilingRequirement, id: requirement.id, fields: [obligationsFilingRequirement.mark] }],
  });
}

/** The requirement and its obligation, for a write. */
export async function requirementForWrite(ctx: CommandContext, requirementId: Id): Promise<{ requirement: RequirementRow; obligation: ObligationRow }> {
  const [requirement] = await ctx.tx.select().from(obligationsFilingRequirement)
    .where(and(eq(obligationsFilingRequirement.organizationId, ctx.organization.id), eq(obligationsFilingRequirement.id, requirementId)))
    .for('update');
  if (!requirement) throw notFound('filing_requirement');
  const obligation = await authorizeObligationWrite(ctx, requirement.obligationId, OBLIGATIONS_MANAGE);
  return { requirement, obligation };
}

/**
 * Builds a new revision of a requirement: after a source fact was corrected (the original again,
 * while nothing was accepted), or as a rectification or exclusion citing the accepted receipt. The
 * pack's builder reads the facts again; nothing is sent by this.
 */
export const rebuildRevision = defineCommand('obligations.rebuildRevision', async (ctx, input: { requirementId: Id; action: RevisionAction }) => {
  const { requirement, obligation } = await requirementForWrite(ctx, input.requirementId);
  ctx.expectVersion(requirement.version);
  if (requirement.mark !== null) throw refuse('domain_rule_violated', 'requirement_closed');
  if (input.action !== 'original' && !requirement.receipt) throw refuse('domain_rule_violated', 'needs_receipt', ['action']);
  if (input.action === 'original' && requirement.authority === 'accepted') throw refuse('domain_rule_violated', 'already_accepted', ['action']);
  const updated = await buildRevision(ctx, requirement, obligation, { action: input.action, citesReceipt: input.action === 'original' ? null : requirement.receipt, stale: false });
  return { id: updated.id, preparation: updated.preparation, blockedReason: updated.blockedReason, version: updated.version };
});

/**
 * Re-checks the requirements of a Legal Entity (or of one relationship there) blocked on unknown
 * history, after an External Filing Record or an accepted predecessor: each is rebuilt, so the
 * notice says what is now known.
 */
export async function recheckBlocked(ctx: CommandContext, legalEntityId: Id, relationshipId: Id | null): Promise<void> {
  const rows = await ctx.tx.select({ requirement: obligationsFilingRequirement, obligation: obligationsObligation })
    .from(obligationsFilingRequirement)
    .innerJoin(obligationsObligation, and(eq(obligationsObligation.organizationId, obligationsFilingRequirement.organizationId), eq(obligationsObligation.id, obligationsFilingRequirement.obligationId)))
    .where(and(
      eq(obligationsFilingRequirement.organizationId, ctx.organization.id),
      eq(obligationsFilingRequirement.blockedReason, 'external_history_unknown'),
      eq(obligationsObligation.legalEntityId, legalEntityId),
      ...(relationshipId ? [eq(obligationsObligation.relationshipId, relationshipId)] : []),
    ));
  for (const row of rows) {
    if (producerBuilders.has(row.obligation.producer)) continue;
    await buildRevision(ctx, row.requirement, row.obligation, { action: 'original', citesReceipt: null, stale: false });
  }
}
