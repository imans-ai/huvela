import { authorize } from '../../../kernel/access';
import { packFor, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { basePay, paySchedules } from '../../pay';
import { defineInputSource } from '../inputs/ports';
import { refuse } from './errors';
import { contentHash } from './hash';
import { type NoticeFacts, type VacationQuantityInput, payrollQuantitiesPort } from './ports';
import { findIndividualRun, openRunRow, recordRepeated } from './runs';
import { type RunView, findRun, runView } from './store';

export interface IndividualRunRequest {
  readonly kind: 'vacation' | 'termination';
  readonly relationshipId: Id;
  readonly triggeringFact: Id;
}

export interface IndividualRunFacts {
  vacationGrant(ctx: OperationContext, input: IndividualRunRequest): Promise<(VacationQuantityInput & { readonly periods?: readonly unknown[]; readonly absenceIds?: readonly Id[] }) | null>;
  noticeFacts(ctx: OperationContext, input: IndividualRunRequest): Promise<NoticeFacts | null>;
}

const unavailable: IndividualRunFacts = { vacationGrant: async () => null, noticeFacts: async () => null };
let facts = unavailable;

/** Composition supplies source-owned facts; payroll, not callers, chooses the pack and quantities. */
export function registerIndividualRunFacts(adapter: Partial<IndividualRunFacts>): () => void {
  const previous = facts;
  const registered = { ...facts, ...adapter };
  facts = registered;
  return () => {
    if (facts === registered) facts = previous;
  };
}

export const requestIndividualRun = defineCommand('payroll.requestIndividualRun', async (ctx, input: IndividualRunRequest): Promise<RunView> => {
  if (input.kind !== 'vacation' && input.kind !== 'termination') throw refuse('invalid_input', 'run_kind');
  const relationship = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!relationship) throw refuse('not_found', 'individual_fact_missing');
  await authorize(ctx, { capability: 'huvela.payroll.prepare', subject: relationship, classes: ['payroll_financial'] });
  return openIndividualRun(ctx, input, relationship.legalEntityId);
});

/** React to Time Off's committed programming event inside its outbox delivery transaction. */
export async function requestVacationRunFromProgramming(ctx: CommandContext, input: { relationshipId: Id; programmingId: Id }): Promise<void> {
  const relationship = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!relationship) throw refuse('not_found', 'individual_fact_missing');
  await openIndividualRun(ctx, { kind: 'vacation', relationshipId: input.relationshipId, triggeringFact: input.programmingId }, relationship.legalEntityId, 'vacation_programming');
}

async function openIndividualRun(ctx: CommandContext, input: IndividualRunRequest, legalEntityId: Id, source?: 'vacation_programming'): Promise<RunView> {
  const previous = await findIndividualRun(ctx, input.kind, input.relationshipId, input.triggeringFact);
  if (previous) {
    await recordRepeated(ctx, previous);
    return runView(previous);
  }

  const grant = input.kind === 'vacation' ? await facts.vacationGrant(ctx, input) : null;
  const notice = input.kind === 'termination' ? await facts.noticeFacts(ctx, input) : null;
  const date = grant?.startsOn ?? notice?.terminationDate;
  if (!date) throw refuse('not_found', 'individual_fact_missing');
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const quantities = portFor(entity, payrollQuantitiesPort, date);
  const snapshot = grant ? quantities.vacationInputs(grant) : quantities.terminationInputs(notice!);
  const pay = await basePay(ctx, { relationshipId: input.relationshipId, date: notice?.lastDayWorked ?? date });
  const schedule = pay.state === 'known' ? pay.value.payScheduleId : (await paySchedules(ctx, { legalEntityId: entity.id })).find(item => item.isDefault)?.id;
  if (!schedule) throw refuse('domain_rule_violated', 'individual_schedule_missing');
  const pack = packFor(entity);
  const row = await openRunRow(ctx, {
    legalEntityId: entity.id, payScheduleId: schedule, periodDate: date, runKind: input.kind,
    relationshipId: input.relationshipId, triggerRef: input.triggeringFact,
  }, { detail: { ...snapshot, ...(grant?.absenceIds ? { absenceIds: grant.absenceIds } : {}), pack: pack.code, release: pack.release }, payBy: snapshot.payBy, ...(source ? { source } : {}) });
  return runView(row);
}

/** Context for the processor's regular and 13th packages. An election is not evidence of payment. */
export async function vacationRunReference(ctx: OperationContext, input: { relationshipId: Id; programmingId: Id }) {
  const row = await findIndividualRun(ctx, 'vacation', input.relationshipId, input.programmingId);
  return row && row.state !== 'cancelled' ? { runId: row.id, paymentConfirmed: row.payment === 'confirmed' } : null;
}

export const individualRunSource = defineInputSource({
  id: 'individual', labelKey: 'huvela.payroll.ports.quantities', streams: [],
  factTypes: [
    { type: 'individual.vacation', labelKey: 'huvela.payroll.individual.vacation', unit: 'none', mapped: false },
    { type: 'individual.termination', labelKey: 'huvela.payroll.individual.termination', unit: 'none', mapped: false },
    { type: 'individual.base_reference', labelKey: 'huvela.payroll.individual.base_reference', unit: 'days', mapped: false },
  ],
  readiness: async () => ({ state: 'ready' }),
  async collect(ctx, scope) {
    if (scope.runKind !== 'vacation' && scope.runKind !== 'termination') return { facts: [], readings: [], watches: [], revision: '' };
    const row = await findRun(ctx, scope.runId);
    const { personId, relationshipId, individualInputs, triggerRef } = row;
    const collected = personId && relationshipId && individualInputs
      ? [{ personId, relationshipId, factType: `individual.${scope.runKind}`, detail: individualInputs, sourceRef: triggerRef }]
      : [];
    return { facts: collected, readings: [], watches: [], revision: contentHash(collected) };
  },
});
