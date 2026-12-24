/**
 * Reconciliation (ADR 0031): bringing one relationship's lots in line with its policies and its
 * regimes as of a date. It is the only writer of generated entries, and every entry it writes
 * carries an idempotency key, so running it twice posts nothing twice.
 *
 * - Policies: the assignment is re-resolved; each cycle from the policy's first version to the date
 *   gets its lot and the step entries it lacks; in the open cycle a step whose planned quantity
 *   changed under a new version gets one `adjustment` for the difference (closed cycles are never
 *   rewritten; manual adjustments are never touched).
 * - Closing a cycle: what is left moves to a carry-over lot up to the cap, with its own expiry; the
 *   rest expires. Lots past their expiry expire what they still hold.
 * - Regimes: the pack's `evaluate` is replayed in full and reconciled into lots keyed by sequence; a
 *   new period is a `grant`, a changed entitlement a `regime_adjustment`, a forfeited period is
 *   closed with its reason; a lot whose consumption no longer fits, or that the replay no longer
 *   returns, waits as `needs_review`.
 *
 * `reconcileRelationship` is the operation; the `reconcile` command (a person asking from the
 * balance screen) and the daily due work call it.
 */
import { and, asc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { resolveRuleParameter, ruleParameters } from '../../../kernel/rules';
import { type DueWork, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { relationshipsIn, traits } from '../../people';
import { away, collectiveRestarts, typeByCode } from './absence-core';
import { authorizeAbout } from './access';
import { activePolicies, reassign, versionOn } from './assignments';
import { figuresOf } from './domain/ledger';
import { type PolicyRules, closeCycle, cyclesBetween, planCycle } from './domain/policy';
import { Quantity } from './domain/quantity';
import { entitlementChanged } from './events';
import { lotKind } from './kinds';
import { type LotRow, type RelationshipAnchors, anchorsOf, appendEntry, lockLots, lotsWithEntries, upsertLot } from './lots';
import { notifyBalanceChanged } from './notices';
import { type RegimeInput, entitlementRegimesPort } from './ports';
import { timeOffEntitlementLot, timeOffLedgerEntry, timeOffPolicyVersion } from './schema';
import { hoursWorked } from './units';
import { reconcileWork } from './work';

/** What a run changed, for the audit trail and the events. */
interface Changes {
  readonly lots: Map<Id, { lot: LotRow; change: 'created' | 'posted' | 'expired' | 'forfeited' | 'reconciled'; entries: Id[] }>;
}

function note(changes: Changes, lot: LotRow, change: 'created' | 'posted' | 'expired' | 'forfeited' | 'reconciled', entryId?: Id): void {
  const existing = changes.lots.get(lot.id);
  if (existing) {
    if (entryId) existing.entries.push(entryId);
    if (change !== 'posted') existing.change = change;
    return;
  }
  changes.lots.set(lot.id, { lot, change, entries: entryId ? [entryId] : [] });
}

// ---------------------------------------------------------------------------------------------
// Policies

async function pausedDaysFn(ctx: CommandContext, relationshipId: Id, rules: PolicyRules, from: LocalDate, to: LocalDate): Promise<(a: LocalDate, b: LocalDate) => number> {
  if (rules.pausingCategories.length === 0) return () => 0;
  const entries = (await away(ctx, { relationshipIds: [relationshipId], from, to })).get(relationshipId) ?? [];
  const paused = entries.filter(entry => entry.coverage === 'full_day' && rules.pausingCategories.includes(entry.category));
  return (a, b) => paused.reduce((days, entry) => {
    const start = LocalDate.max(a, entry.from);
    const end = LocalDate.min(b, entry.to);
    return LocalDate.compare(start, end) > 0 ? days : days + LocalDate.daysBetween(start, end) + 1;
  }, 0);
}

async function hoursFn(ctx: CommandContext, relationshipId: Id, rules: PolicyRules, from: LocalDate, to: LocalDate): Promise<(a: LocalDate, b: LocalDate) => Quantity | null> {
  if (rules.method !== 'per_hours_worked') return () => null;
  const known = new Map<string, Quantity | null>();
  for (let month = LocalDate.startOfMonth(from); LocalDate.compare(month, to) <= 0; month = LocalDate.addMonths(month, 1)) {
    const end = LocalDate.min(LocalDate.endOfMonth(month), to);
    known.set(`${month}`, await hoursWorked(ctx, { relationshipId, from: month, to: end }));
  }
  return a => known.get(`${LocalDate.startOfMonth(a)}`) ?? null;
}

async function reconcilePolicies(ctx: CommandContext, relationship: RelationshipAnchors, asOf: LocalDate, changes: Changes): Promise<void> {
  const typeCodes = [...new Set((await activePolicies(ctx, { on: asOf })).map(item => item.policy.absenceTypeCode))];
  for (const absenceTypeCode of typeCodes) {
    const assigned = await reassign(ctx, relationship, absenceTypeCode, asOf);
    if (assigned.state !== 'assigned' || !assigned.policyId) continue;
    const first = await firstVersion(ctx, assigned.policyId);
    if (!first) continue;
    const firstRules = first.rules;
    const from = LocalDate.max(relationship.start, first.validFrom);
    for (const cycle of cyclesBetween(firstRules, relationship.start, from, asOf)) {
      // The version in force at the cycle's last day (or today, in the open cycle): a new version
      // applies to the open cycle from its date; a closed cycle keeps the steps it posted.
      const version = await versionOn(ctx, assigned.policyId, LocalDate.max(LocalDate.min(cycle.to, asOf), first.validFrom));
      if (!version) continue;
      const rules = version.rules;
      const cycleEnd = LocalDate.min(cycle.to, asOf);
      const plan = planCycle(rules, cycle, {
        start: relationship.start,
        end: relationship.end,
        asOf,
        pausedDays: await pausedDaysFn(ctx, relationship.id, rules, cycle.from, cycleEnd),
        hoursWorked: await hoursFn(ctx, relationship.id, rules, cycle.from, cycleEnd),
      });
      if (!plan) continue;
      const open = LocalDate.compare(cycle.to, asOf) >= 0;
      const key = `policy:${assigned.policyId}:${cycle.from}`;
      // A cycle that has posted nothing yet (a manual policy, a start ahead) gets no empty lot.
      if (plan.entries.length === 0 && !(await lotsWithEntries(ctx, { relationshipId: relationship.id, absenceTypeCodes: [absenceTypeCode] })).rows.some(row => row.key === key)) continue;
      const { lot, created } = await upsertLot(ctx, {
        relationship,
        absenceTypeCode,
        key,
        source: 'policy',
        earnFrom: plan.earnFrom,
        earnTo: plan.earnTo,
        availableFrom: plan.availableFrom,
        useBy: plan.useBy,
        expiresOn: LocalDate.addDays(cycle.to, 1),
        unit: rules.unit,
        state: open ? (LocalDate.compare(plan.availableFrom, asOf) <= 0 ? 'vested' : 'accruing') : 'vested',
        policyId: assigned.policyId,
        policyVersionId: version.id,
        basis: { lines: [{ key: 'huvela.time_off_entitlements.basis.policy', params: { version: version.number, method: rules.method } }] },
      });
      if (created) note(changes, lot, 'created');
      const { entries } = await lotsWithEntries(ctx, { relationshipId: relationship.id, absenceTypeCodes: [absenceTypeCode] });
      for (const step of plan.entries) {
        const stepKey = `policy:${relationship.id}:${assigned.policyId}:${cycle.from}:${step.step}`;
        const posted = entries.filter(entry => entry.idempotencyKey !== null && entry.idempotencyKey.startsWith(stepKey));
        if (posted.length === 0) {
          const entry = await appendEntry(ctx, { lot, kind: step.kind, quantity: step.quantity, effectiveOn: step.effectiveOn, idempotencyKey: stepKey });
          if (entry) note(changes, lot, 'posted', entry.id);
          continue;
        }
        if (!open) continue;
        const sum = Quantity.sum(posted.map(entry => entry.quantity));
        if (Quantity.compare(sum, step.quantity) === 0) continue;
        const entry = await appendEntry(ctx, {
          lot,
          kind: 'adjustment',
          quantity: Quantity.minus(step.quantity, sum),
          effectiveOn: step.effectiveOn,
          reason: 'huvela.time_off_entitlements.reasons.policy_version',
          idempotencyKey: `${stepKey}:v${version.number}`,
        });
        if (entry) note(changes, lot, 'posted', entry.id);
      }
      if (!open) await closePolicyCycle(ctx, relationship, absenceTypeCode, lot, rules, cycle, asOf, changes);
    }
  }
}

async function firstVersion(ctx: CommandContext, policyId: Id): Promise<typeof timeOffPolicyVersion.$inferSelect | null> {
  const [row] = await ctx.tx.select().from(timeOffPolicyVersion)
    .where(and(eq(timeOffPolicyVersion.organizationId, ctx.organization.id), eq(timeOffPolicyVersion.policyId, policyId)))
    .orderBy(asc(timeOffPolicyVersion.number))
    .limit(1);
  return row ?? null;
}

async function closePolicyCycle(ctx: CommandContext, relationship: RelationshipAnchors, absenceTypeCode: string, lot: LotRow, rules: PolicyRules, cycle: { from: LocalDate; to: LocalDate }, asOf: LocalDate, changes: Changes): Promise<void> {
  if (lot.state === 'closed' || lot.state === 'expired') return;
  const { facts } = await lotsWithEntries(ctx, { relationshipId: relationship.id, absenceTypeCodes: [absenceTypeCode] });
  const own = facts.find(item => item.id === lot.id);
  if (!own) return;
  // What pending requests hold stays on the lot, so their approval still finds it; the rest moves on.
  const figures = figuresOf(own, asOf);
  const closing = closeCycle(rules, cycle, Quantity.minus(figures.balance, figures.reserved));
  const closedOn = LocalDate.addDays(cycle.to, 1);
  if (Quantity.isPositive(closing.carry)) {
    const { lot: carryLot } = await upsertLot(ctx, {
      relationship,
      absenceTypeCode,
      key: `carry:${lot.policyId}:${cycle.from}`,
      source: 'policy',
      earnFrom: cycle.from,
      earnTo: cycle.to,
      availableFrom: closedOn,
      useBy: closing.carryExpiresOn ? LocalDate.addDays(closing.carryExpiresOn, -1) : null,
      expiresOn: closing.carryExpiresOn,
      unit: rules.unit,
      state: closing.carryExpiresOn && LocalDate.compare(closing.carryExpiresOn, asOf) <= 0 ? 'expired' : 'vested',
      policyId: lot.policyId,
      basis: { lines: [{ key: 'huvela.time_off_entitlements.basis.carry_over', params: { from: cycle.from, to: cycle.to } }] },
    });
    const out = await appendEntry(ctx, { lot, kind: 'carry_over', quantity: Quantity.negate(closing.carry), effectiveOn: closedOn, idempotencyKey: `close:${lot.id}:carry_out` });
    const into = await appendEntry(ctx, { lot: carryLot, kind: 'carry_over', quantity: closing.carry, effectiveOn: closedOn, idempotencyKey: `close:${lot.id}:carry_in` });
    if (out) note(changes, lot, 'reconciled', out.id);
    if (into) note(changes, carryLot, 'created', into.id);
  }
  if (Quantity.isPositive(closing.expire)) {
    const expired = await appendEntry(ctx, { lot, kind: 'expiry', quantity: Quantity.negate(closing.expire), effectiveOn: closedOn, idempotencyKey: `close:${lot.id}:expiry` });
    if (expired) note(changes, lot, 'expired', expired.id);
  }
  await setState(ctx, lot, 'closed', null);
}

/** Lots past their expiry give up what they still hold. */
async function expireLots(ctx: CommandContext, relationship: RelationshipAnchors, asOf: LocalDate, changes: Changes): Promise<void> {
  const { rows, facts } = await lotsWithEntries(ctx, { relationshipId: relationship.id });
  for (const row of rows) {
    if (!row.expiresOn || LocalDate.compare(row.expiresOn, asOf) > 0) continue;
    if (row.state === 'expired' || row.state === 'closed' || row.state === 'forfeited') continue;
    const own = facts.find(item => item.id === row.id);
    const balance = own ? figuresOf(own, asOf).balance : Quantity.zero;
    if (Quantity.isPositive(balance)) {
      const entry = await appendEntry(ctx, { lot: row, kind: 'expiry', quantity: Quantity.negate(balance), effectiveOn: row.expiresOn, idempotencyKey: `expire:${row.id}` });
      if (entry) note(changes, row, 'expired', entry.id);
    }
    await setState(ctx, row, 'expired', null);
  }
}

async function setState(ctx: CommandContext, lot: LotRow, state: LotRow['state'], reason: string | null): Promise<void> {
  if (lot.state === state && (lot.stateReason ?? null) === reason) return;
  await ctx.tx.update(timeOffEntitlementLot)
    .set({ state, stateReason: reason, version: lot.version + 1 })
    .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.id, lot.id)));
}

// ---------------------------------------------------------------------------------------------
// Regimes

async function regimeParameters(ctx: CommandContext, relationshipId: Id, keys: readonly string[], asOf: LocalDate): Promise<Record<string, string | number | boolean> | null> {
  const values: Record<string, string | number | boolean> = {};
  for (const key of keys) {
    const parameter = ruleParameters().find(item => item.key === key);
    if (!parameter) return null;
    const resolution = await resolveRuleParameter(ctx, { parameter, relationshipId, date: asOf });
    if (resolution.status !== 'resolved' || resolution.value === null || typeof resolution.value === 'object') return null;
    values[key] = resolution.value;
  }
  return values;
}

async function reconcileRegimes(ctx: CommandContext, relationship: RelationshipAnchors, asOf: LocalDate, changes: Changes): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  if (capability(entity, entitlementRegimesPort, asOf).level === 'unsupported') return;
  const regimes = portFor(entity, entitlementRegimesPort, asOf);
  const facts = await traits(ctx, { relationshipId: relationship.id, date: asOf });
  if (!facts.accruesLeave) return;
  const end = relationship.end ? LocalDate.min(relationship.end, asOf) : asOf;
  const awayEntries = (await away(ctx, { relationshipIds: [relationship.id], from: relationship.start, to: end })).get(relationship.id) ?? [];
  for (const regime of regimes.regimes) {
    if (regime.covers({ kind: facts.kind, category: facts.category }) !== 'supported') continue;
    const type = await typeByCode(ctx, { code: regime.absenceTypeCode, legalEntityId: relationship.legalEntityId, on: asOf });
    if (!type) continue;
    // Resolved on a day the relationship is in force: the last one replayed for an ended relationship.
    const parameters = await regimeParameters(ctx, relationship.id, regime.parameters, LocalDate.max(relationship.start, end));
    if (parameters === null) continue;
    const input: RegimeInput = {
      relationship: { id: relationship.id, start: relationship.start, end: relationship.end, kind: facts.kind, category: facts.category },
      anchor: await openingAnchor(ctx, relationship.id, type.code, regime.code),
      segments: awayEntries.filter(entry => entry.coverage === 'full_day').map(entry => ({ startsOn: entry.from, endsOn: entry.to, category: entry.category, provisional: entry.provisional })),
      unjustifiedDays: awayEntries.filter(entry => entry.category === 'unjustified').flatMap((entry) => {
        const days: LocalDate[] = [];
        for (let date = entry.from; LocalDate.compare(date, entry.to) <= 0; date = LocalDate.addDays(date, 1)) days.push(date);
        return days;
      }),
      collectiveRestarts: await collectiveRestarts(ctx, { relationshipId: relationship.id, typeCode: type.code }),
      parameters,
      asOf,
    };
    const evaluation = regimes.evaluate(regime.code, input);
    if (evaluation.status === 'unsupported') continue;
    const { rows, entries } = await lotsWithEntries(ctx, { relationshipId: relationship.id, absenceTypeCodes: [type.code] });
    const seen = new Set<string>();
    for (const period of evaluation.periods) {
      const key = `regime:${regime.code}:${period.sequence}`;
      seen.add(key);
      const existing = rows.find(row => row.key === key);
      const consumed = existing ? Quantity.negate(Quantity.sum(entries.filter(entry => entry.lotId === existing.id && (entry.kind === 'consumption' || entry.kind === 'reversal')).map(entry => entry.quantity))) : Quantity.zero;
      const entitled = Quantity.is(period.entitled) ? Quantity.parse(period.entitled) : Quantity.zero;
      const doesNotFit = Quantity.compare(consumed, entitled) > 0 && Quantity.isPositive(consumed);
      const state = doesNotFit ? 'needs_review' : period.state;
      const { lot, created } = await upsertLot(ctx, {
        relationship,
        absenceTypeCode: type.code,
        key,
        source: 'regime',
        earnFrom: period.earnFrom,
        earnTo: period.earnTo,
        availableFrom: period.availableFrom,
        useBy: period.useBy,
        expiresOn: period.expiresOn,
        unit: regime.unit,
        state,
        stateReason: doesNotFit ? 'huvela.time_off_entitlements.reasons.remap_needed' : period.reasonKey ?? null,
        regimeCode: regime.code,
        regimeSequence: period.sequence,
        basis: period.basis,
        pins: evaluation.pins,
      });
      if (created) note(changes, lot, 'created');
      const granted = Quantity.sum(entries.filter(entry => entry.lotId === lot.id && (entry.kind === 'grant' || entry.kind === 'regime_adjustment')).map(entry => entry.quantity));
      const target = period.state === 'forfeited' ? Quantity.zero : entitled;
      if (Quantity.compare(granted, target) !== 0) {
        const count = entries.filter(entry => entry.lotId === lot.id && (entry.kind === 'grant' || entry.kind === 'regime_adjustment')).length;
        const entry = await appendEntry(ctx, {
          lot,
          kind: count === 0 ? 'grant' : 'regime_adjustment',
          quantity: Quantity.minus(target, granted),
          effectiveOn: period.availableFrom,
          reason: period.reasonKey ?? null,
          idempotencyKey: `regime:${lot.id}:${count}`,
        });
        if (entry) note(changes, lot, period.state === 'forfeited' ? 'forfeited' : 'reconciled', entry.id);
      }
    }
    // A lot the replay no longer returns waits for a person, never silently dropped; a closed one
    // (before a recorded opening state) stays closed.
    for (const row of rows) {
      if (row.source !== 'regime' || row.regimeCode !== regime.code || seen.has(row.key)) continue;
      if (row.state !== 'needs_review' && row.state !== 'closed') {
        await setState(ctx, row, 'needs_review', 'huvela.time_off_entitlements.reasons.period_gone');
        note(changes, row, 'reconciled');
      }
    }
  }
}

/** The opening state an import recorded for a regime (sequence and start of the open period), or `null`. */
async function openingAnchor(ctx: CommandContext, relationshipId: Id, absenceTypeCode: string, regimeCode: string): Promise<RegimeInput['anchor']> {
  const { rows } = await lotsWithEntries(ctx, { relationshipId, absenceTypeCodes: [absenceTypeCode] });
  const opening = rows.filter(row => row.source === 'opening' && row.regimeCode === regimeCode && row.regimeSequence !== null)
    .sort((a, b) => (a.regimeSequence ?? 0) - (b.regimeSequence ?? 0))[0];
  return opening && opening.regimeSequence !== null ? { sequence: opening.regimeSequence, earnFrom: opening.earnFrom } : null;
}

// ---------------------------------------------------------------------------------------------
// The operation

/** Reconciles one relationship as of a date; returns how many lots changed. Records an audit event per changed lot. */
export async function reconcileRelationship(ctx: CommandContext, relationshipId: Id, asOf: LocalDate): Promise<number> {
  const relationship = await anchorsOf(ctx, relationshipId);
  await lockLots(ctx, relationship.id);
  const changes: Changes = { lots: new Map() };
  await reconcilePolicies(ctx, relationship, asOf, changes);
  await reconcileRegimes(ctx, relationship, asOf, changes);
  await expireLots(ctx, relationship, asOf, changes);
  for (const { lot, change, entries } of changes.lots.values()) {
    await recordAuditEvent(ctx, {
      action: `time-off.lot.${change}`,
      subject: { kind: lotKind, id: lot.id, personId: lot.personId, legalEntityId: lot.legalEntityId, employmentRelationshipId: lot.relationshipId },
      changes: [
        { table: timeOffEntitlementLot, id: lot.id, fields: [timeOffEntitlementLot.state, timeOffEntitlementLot.earnFrom, timeOffEntitlementLot.earnTo] },
        ...entries.map(id => ({ table: timeOffLedgerEntry, id, fields: [timeOffLedgerEntry.kind, timeOffLedgerEntry.quantity] })),
      ],
    });
    await publish(ctx, entitlementChanged, {
      subject: { kind: lotKind, id: lot.id },
      legalEntityId: lot.legalEntityId,
      data: { relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId, lotId: lot.id, change, effectiveOn: asOf },
    });
    if (change === 'created' || change === 'expired') await notifyBalanceChanged(ctx, lot, change, asOf);
  }
  return changes.lots.size;
}

/** HR asks for a relationship's balance to be brought up to date now (the balance screen's action). */
export const reconcile = defineCommand('time-off.reconcile', async (ctx, input: { relationshipId: Id; asOf?: LocalDate | null }): Promise<{ readonly changedLots: number }> => {
  const relationship = await anchorsOf(ctx, input.relationshipId);
  await authorizeAbout(ctx, { capability: 'huvela.time_off.manage', relationship });
  const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
  const changedLots = await reconcileRelationship(ctx, relationship.id, input.asOf ?? today(ctx.clock, entity.timeZone));
  await recordAuditEvent(ctx, {
    action: 'time-off.entitlements.reconciled',
    subject: { kind: 'employment_relationship', id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, employmentRelationshipId: relationship.id },
  });
  return { changedLots };
});

/** The daily due work of one Legal Entity: every relationship in force today, then tomorrow's run. */
export async function onReconcile(ctx: CommandContext, work: DueWork<{ legalEntityId: Id }>): Promise<void> {
  const entity = await getLegalEntity(ctx, { id: work.payload.legalEntityId }).catch(() => null);
  if (!entity) return;
  const asOf = today(ctx.clock, entity.timeZone);
  for (const row of await relationshipsIn(ctx, { legalEntityIds: [entity.id], on: asOf, reader: 'organization' })) {
    await reconcileRelationship(ctx, row.id, asOf);
  }
  await schedule(ctx, reconcileWork, {
    subject: { kind: subjectKinds.parse('legal_entity'), id: entity.id },
    key: `entity:${entity.id}`,
    due: { date: LocalDate.addDays(asOf, 1), timeZone: entity.timeZone },
    payload: { legalEntityId: entity.id },
  });
}
