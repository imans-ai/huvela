import { createHash } from 'node:crypto';
import { noticeFacts, offboardingCase, registerJourneyAction } from '../../areas/journeys';
import { JOURNEY_ACTIONS } from '../../areas/obligations';
import { defineInputSource, payrollQuantitiesPort, registerIndividualRunFacts, registerInputSource, requestVacationRunFromProgramming, type InputFactDraft, vacationEvidenceRecorded, vacationRunReference } from '../../areas/payroll';
import { awayOn, completeFormalityAuthoritatively, confirmedVacationGrant, payrollFacts, registerFormalityCompleter, vacationProgrammed } from '../../areas/time-off';
import { capability, packFor, portFor } from '../../kernel/country';
import type { CommandContext } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { people } from '../../kernel/people-port';
import { getLegalEntity } from '../../kernel/structure';
import { LocalDate } from '../../kernel/time';
import { vacationSettlementOfNotice } from '../time-off/formalities';

/** Called by the vacation run that holds actual payment evidence, or by receipt issuance. */
export async function completeVacationFormality(ctx: CommandContext, input: { absenceId: Id; kind: 'payment' | 'receipt'; evidenceId: Id }) {
  return completeFormalityAuthoritatively(ctx, { absenceId: input.absenceId, code: `vacation_${input.kind}`, evidenceReference: input.evidenceId });
}

export const timeOffSource = defineInputSource({
  id: 'time_off',
  labelKey: 'huvela.time_off.handoffs.payroll_time_off',
  factTypes: [
    { type: 'time_off.absence', labelKey: 'huvela.time_off.handoffs.payroll_time_off', unit: 'none', mapped: false },
    { type: 'time_off.unpaid_absence', labelKey: 'huvela.time_off.handoffs.payroll_time_off', unit: 'days', mapped: true },
    { type: 'time_off.vacation_grant', labelKey: 'huvela.time_off.handoffs.payroll_time_off', unit: 'days', mapped: false },
    { type: 'time_off.cash_out', labelKey: 'huvela.time_off.handoffs.payroll_time_off', unit: 'none', mapped: false },
    { type: 'time_off.thirteenth', labelKey: 'huvela.payroll.individual.thirteenth', unit: 'units', mapped: false },
  ],
  streams: [],
  readiness: async () => ({ state: 'ready' }),
  async collect(ctx, scope, relationships) {
    if (scope.runKind === 'thirteenth_first' || scope.runKind === 'thirteenth_second') {
      const year = LocalDate.parts(scope.periodTo).year;
      const from = LocalDate.of(year, 1, 1);
      const entity = await getLegalEntity(ctx, { id: scope.legalEntityId });
      const pack = packFor(entity);
      const quantities = portFor(entity, payrollQuantitiesPort, scope.periodTo);
      const read = await payrollFacts(ctx, { legalEntityId: scope.legalEntityId, from, to: LocalDate.of(year, 12, 31), asKnownAt: scope.asKnownAt });
      const employment = await Promise.all(relationships.map(item => people(ctx).employment(ctx, { relationshipId: item.relationshipId })));
      const facts: InputFactDraft[] = [];
      for (const [index, item] of relationships.entries()) {
        const employed = employment[index];
        if (!employed) continue;
        const timeOff = read.relationships.find(row => row.relationshipId === item.relationshipId);
        const segments = timeOff?.segments ?? [];
        const counted = quantities.twelfths({ year, asOf: scope.periodTo,
          service: [{ from: employed.start, to: scope.periodTo }],
          excluded: segments.filter(segment => segment.dayPart === 'full' && segment.status === 'final' && segment.treatment.countsForAnnualBonus === false),
        });
        const elected = timeOff?.vacationGrants.filter(grant => grant.thirteenthAdvance && grant.periods.some(period => period.startsOn <= scope.periodTo)) ?? [];
        const vacationAdvance = await Promise.all(elected.map(async grant => ({ programmingId: grant.programmingId,
          run: await vacationRunReference(ctx, { relationshipId: item.relationshipId, programmingId: grant.programmingId }),
        })));
        facts.push({ ...item, factType: 'time_off.thirteenth', quantity: String(counted.twelfths), unit: 'units', detail: {
          ...counted, year, pack: pack.code, release: pack.release, status: 'proposed',
          needsReview: segments.some(segment => segment.status !== 'final' || segment.treatment.countsForAnnualBonus === 'needs_review'),
          vacationAdvance,
        } });
      }
      const ids = new Set(relationships.map(item => item.relationshipId));
      const readings = read.relationships.filter(row => ids.has(row.relationshipId)).flatMap(row => row.readings);
      return { facts, readings, watches: [], revision: createHash('sha256').update(JSON.stringify(facts)).digest('hex') };
    }
    const read = await payrollFacts(ctx, { legalEntityId: scope.legalEntityId, from: scope.periodFrom, to: scope.periodTo, asKnownAt: scope.asKnownAt });
    const ids = new Set(relationships.map(item => item.relationshipId));
    const selected = read.relationships.filter(item => ids.has(item.relationshipId));
    const facts: InputFactDraft[] = [];
    for (const { relationshipId, personId, segments, vacationGrants, cashOuts } of selected) {
      for (const segment of segments) {
        const unpaid = segment.treatment.payer === 'none' && segment.status === 'final';
        facts.push({ relationshipId, personId, factType: unpaid ? 'time_off.unpaid_absence' : 'time_off.absence',
          from: segment.from, to: segment.to, quantity: segment.quantity, unit: segment.unit, sourceRef: segment.segmentId,
          detail: { absenceId: segment.absenceId, version: segment.absenceVersion, payer: segment.treatment.payer, status: segment.status },
        });
      }
      for (const grant of vacationGrants) {
        const run = scope.runKind === 'regular' ? await vacationRunReference(ctx, { relationshipId, programmingId: grant.programmingId }) : null;
        facts.push({ relationshipId, personId, factType: 'time_off.vacation_grant', sourceRef: grant.programmingId,
          detail: { periods: grant.periods, soldDays: grant.soldDays, soldWithPeriod: grant.soldWithPeriod, thirteenthAdvance: grant.thirteenthAdvance,
            ...(run ? { settled_on_run: run.runId, paymentConfirmed: run.paymentConfirmed } : {}),
          },
        });
      }
      for (const cash of cashOuts) facts.push({ relationshipId, personId, factType: 'time_off.cash_out', from: cash.effectiveOn,
        to: cash.effectiveOn, quantity: cash.quantity, sourceRef: cash.entryId, detail: { lotId: cash.lotId },
      });
    }
    return { facts, revision: createHash('sha256').update(JSON.stringify([read.revision, facts])).digest('hex'), readings: selected.flatMap(item => item.readings), watches: [] };
  },
});

export function register(): void {
  for (const action of JOURNEY_ACTIONS) {
    if (action.key === 'payroll.admission_filing') {
      registerJourneyAction(action);
      continue;
    }
    registerJourneyAction({
      ...action,
      async status(ctx, ref) {
        const status = await action.status(ctx, ref);
        if (status !== 'done') return status;
        const relationshipId = Id.schema.safeParse(ref.split(':').at(-1));
        if (!relationshipId.success) return 'blocked';
        const employment = await people(ctx).employment(ctx, { relationshipId: relationshipId.data });
        // Before People records the ending, an empty obligations list is not completion evidence.
        return employment?.end ? 'done' : 'open';
      },
    });
  }
  registerInputSource(timeOffSource);
  registerIndividualRunFacts({
    async noticeFacts(ctx, input) {
      const notice = await noticeFacts(ctx, input);
      if (!notice?.communicated || notice.caseId !== input.triggeringFact) return null;
      const relationship = await people(ctx).employment(ctx, input);
      if (!relationship) return null;
      const ending = await offboardingCase(ctx, { caseId: notice.caseId });
      const { terminationDate, lastDayWorked } = notice;
      const projectedEnd = notice.projectedEnd ?? terminationDate;
      const excluded = await awayOn(ctx, { relationshipIds: [input.relationshipId], from: relationship.start, to: projectedEnd });
      return {
        modality: notice.modality === 'dismissal' ? 'dismissal_without_cause' : notice.modality === 'end_of_term' ? 'fixed_term_end' : notice.modality,
        officialCode: ending.reasonCode, lastDayWorked, terminationDate, projectedEnd,
        noticeDays: notice.baseDays + notice.proportionalDays, noticeRegime: notice.regime, balanceDays: null,
        service: excluded.some(span => span.serviceTimeCounts === 'needs_review') ? [] : [{ from: relationship.start, to: terminationDate }],
        excluded: excluded.filter(span => span.coverage === 'full_day' && span.serviceTimeCounts === false).map(({ from, to }) => ({ from, to })),
        vacationSettlement: await vacationSettlementOfNotice(ctx, notice),
        fixedTermEarlyEnd: notice.modality === 'early_term_break',
      };
    },
    async vacationGrant(ctx, input) {
      const grant = await confirmedVacationGrant(ctx, { programmingId: input.triggeringFact, relationshipId: input.relationshipId });
      const first = grant?.periods[0];
      if (!grant || !first) return null;
      return { startsOn: first.startsOn, days: grant.periods.reduce((total, period) => total + period.days, 0),
        lateDays: grant.periods.reduce((total, period) => total + period.lateDays, 0),
        soldDays: grant.soldDays, thirteenthAdvance: grant.thirteenthAdvance, periods: grant.periods,
        absenceIds: grant.periods.flatMap(period => period.absenceId ? [period.absenceId] : []),
      };
    },
  });
  subscribe(vacationProgrammed, { name: 'payroll.requestVacationRun', async handle(ctx, { data }) {
    const grant = await confirmedVacationGrant(ctx, data);
    const first = grant?.periods[0];
    if (!grant || !first) return;
    const entity = await getLegalEntity(ctx, { id: grant.legalEntityId });
    if (capability(entity, payrollQuantitiesPort, first.startsOn).level === 'unsupported') return;
    await requestVacationRunFromProgramming(ctx, data);
  } });
  subscribe(vacationEvidenceRecorded, { name: 'time-off.completeVacationFormality', async handle(ctx, { data }) {
    const grant = await confirmedVacationGrant(ctx, data);
    if (!grant) return;
    const standing = new Set(grant.periods.map(period => period.absenceId));
    for (const absenceId of data.absenceIds) {
      if (standing.has(absenceId)) await completeVacationFormality(ctx, { absenceId, kind: data.kind, evidenceId: data.evidenceId });
    }
  } });
  for (const code of ['vacation_payment', 'vacation_receipt']) {
    registerFormalityCompleter({ code, module: 'payroll', labelKey: 'huvela.time_off.handoffs.payroll_time_off' });
  }
}
