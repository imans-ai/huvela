/**
 * Composition registration of operation group `register` of the `obligations` area (ADR 0053):
 * subject kinds and capabilities, the Due Work that opens each month's recurring obligations, the
 * authoritative Agenda Source over the Agenda Families of the packs' definitions (`esocial`,
 * `fgts`, `taxes`, `annual_statements`, `terminations` in Brazil; `payroll` and `thirteenth` stay
 * with the pack's statutory calendar until payroll producers open them), and the `people` area's
 * producer, each trigger subscribed to the register's reconciliation. The payroll area registers
 * its run producer here when its runs exist; the `journeys` area registers the Journey Actions
 * (`JOURNEY_ACTIONS`) when it exists.
 */
import { registerAgendaSource } from '../../kernel/agenda';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { type ProducerDefinition, type ProducerReport, agendaSourceOf, defineTrigger, generateWork, handleGenerate, obligationFulfilled, peopleProducer, reconcileFacts, registerObligations, registerProducer } from '../../areas/obligations';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, completeFormalityAuthoritatively, registerFormalityCompleter, reportableLeaveForObligations } from '../../areas/time-off';
import { relationshipsOf } from '../../areas/people';
import { Id } from '../../kernel/ids';
import { brObligationDefinitions } from '../../packs/br/obligations';

const leaveProducer: ProducerDefinition = {
  code: 'time-off.reportable_leaves', area: 'time-off', subjectKind: 'employment_relationship',
  triggers: ([
    [absenceRecorded, 'obligations.leaveRecorded'], [absenceChanged, 'obligations.leaveChanged'],
    [absenceCorrected, 'obligations.leaveCorrected'], [absenceCancelled, 'obligations.leaveCancelled'],
  ] as const).map(([event, name]) => defineTrigger(event, name, async (ctx, { data }): Promise<readonly ProducerReport[]> => {
    const { legalEntityId, absenceId, relationshipId } = data;
    const report = await reportableLeaveForObligations(ctx, { legalEntityId, absenceId });
    const stretch = report?.stretches.find(item => item.status === 'required' || item.status === 'needs_review');
    const relationship = report && (await relationshipsOf(ctx, { personId: report.personId })).find(item => item.id === relationshipId);
    if (!report || !relationship || !stretch) return [{ holds: false, on: 'leave', reference: absenceId }];
    return [{ holds: true, occurrence: { on: 'leave', reference: absenceId, factDate: stretch.start, legalEntityId,
      subjectId: relationshipId, relationshipId, personId: report.personId, relationshipKind: relationship.kind,
      variant: null, params: { fingerprint: stretch.fingerprint },
    } }];
  })),
};

const producers: readonly ProducerDefinition[] = [peopleProducer, leaveProducer];

export function register(): void {
  registerFormalityCompleter({ code: 'leave_filing', module: 'obligations', labelKey: 'huvela.time_off.handoffs.obligations' });
  subscribe(obligationFulfilled, { name: 'obligations.completeLeaveFormality', async handle(ctx, { data }) {
    const reference = data.factReference;
    if (!reference?.startsWith('leave:')) return;
    await completeFormalityAuthoritatively(ctx, { absenceId: Id.parse(reference.slice('leave:'.length)), code: 'leave_filing', evidenceReference: data.obligationId });
  } });
  registerObligations();
  registerWorkHandler(generateWork, handleGenerate);
  registerAgendaSource(agendaSourceOf(brObligationDefinitions.implementation.families));
  for (const producer of producers) {
    registerProducer(producer);
    for (const trigger of producer.triggers) {
      subscribe(trigger.event, {
        name: trigger.name,
        handle: async (ctx, event) => {
          await reconcileFacts(ctx, { producer: producer.code, reports: await trigger.react(ctx, event) });
        },
      });
    }
  }
}
