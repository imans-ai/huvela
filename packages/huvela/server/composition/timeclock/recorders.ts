/**
 * Composition registration of operation group `recorders` of the `timeclock` area: its subject
 * kind, the `timeclock.recorder` port and the `br` pack's implementation (the `generic` pack has
 * none: the port is statutory), and the source that confirms a `rep_a`'s collective agreement
 * clause from the `rules` kernel and lists the clauses the Recorder form offers, which `timeclock`
 * itself never imports (ADR 0041). Run at boot by
 * `server/composition/timeclock.ts`, in group order.
 */
import { registerPortImplementation } from '../../kernel/country';
import { deviceRevoked, registerDeviceCapability } from '../../kernel/devices';
import { acceptanceStatus, acceptancesFor } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import { subscribe } from '../../kernel/outbox';
import { getAgreement, listAgreements } from '../../kernel/rules';
import {
  KIOSK_PUNCH, type RecorderBackingCandidate, type RecorderBackingCandidates, type RecorderBackingSource, journalKioskRevocation, offerKioskStatement,
  registerRecorderBackingCandidates, registerRecorderBackingSource, registerRecorders,
} from '../../areas/timeclock';
import { brRecorder } from '../../packs/br/timeclock';
import { sheetClosed, timeSheetKind } from '../../areas/worktime';

/**
 * A clause backs a Recorder when its agreement is in force on the date, covers the Recorder's Legal
 * Entity (and its Establishment, when the scope line names one), and the clause has an approved
 * version in force. The answer carries the agreement's registration, which the files write.
 */
export const agreementBacking: RecorderBackingSource = async (ctx, question) => {
  let agreement: Awaited<ReturnType<typeof getAgreement>>;
  try {
    agreement = await getAgreement(ctx, { id: question.agreementId, on: question.on });
  }
  catch (error) {
    if (HuvelaError.is(error, 'not_found')) return { confirmed: false, reason: 'agreement_not_found' };
    throw error;
  }
  if (agreement.status !== 'in_force') return { confirmed: false, reason: 'agreement_not_in_force' };
  const covers = agreement.scope.some(line => line.legalEntityId === question.legalEntityId
    && (line.establishmentId === null || question.establishmentId === null || line.establishmentId === question.establishmentId));
  if (!covers) return { confirmed: false, reason: 'agreement_out_of_scope' };
  const clause = agreement.clauses.find(item => item.id === question.clauseId);
  if (!clause) return { confirmed: false, reason: 'clause_not_found' };
  if (clause.current === null) return { confirmed: false, reason: 'clause_not_approved' };
  return { confirmed: true, reference: agreement.registration };
};

/** The approved clauses in force of the agreements that cover the place: what a `rep_a` may name. */
export const agreementClauses: RecorderBackingCandidates = async (ctx, place) => {
  const listed = await listAgreements(ctx, { on: place.on, legalEntityId: place.legalEntityId });
  const found: RecorderBackingCandidate[] = [];
  for (const summary of listed.agreements) {
    if (summary.status !== 'in_force') continue;
    const detail = await getAgreement(ctx, { id: summary.id, on: place.on });
    for (const clause of detail.clauses) {
      if (clause.current === null) continue;
      const question = { ...place, agreementId: detail.id, clauseId: clause.id };
      if (!(await agreementBacking(ctx, question)).confirmed) continue;
      found.push({ agreementId: detail.id, clauseId: clause.id, agreementTitle: detail.title, clauseLabel: `${clause.number} · ${clause.title}`, reference: detail.registration });
    }
  }
  return found;
};

export function register(): void {
  registerRecorders();
  registerPortImplementation(brRecorder);
  registerRecorderBackingSource(agreementBacking);
  registerRecorderBackingCandidates(agreementClauses);
  registerDeviceCapability({ code: KIOSK_PUNCH, kinds: ['kiosk'], identifiesWorker: true });
  subscribe(deviceRevoked, { name: 'timeclock.journalKioskRevocation', handle: (ctx, { data }) => journalKioskRevocation(ctx, data) });
  subscribe(sheetClosed, {
    name: 'timeclock.offerKioskStatement',
    async handle(ctx, { data, occurredAt }) {
      const requests = await acceptancesFor(ctx, { subject: { kind: timeSheetKind, id: data.sheetId } });
      const request = requests.find(item => item.state === 'pending');
      if (!request || (await acceptanceStatus(ctx, { requestId: request.requestId })).level !== 'acknowledgement') return;
      await offerKioskStatement(ctx, { sheetKind: timeSheetKind, sheetId: data.sheetId, relationshipId: data.relationshipId, requestId: request.requestId, issuedAt: occurredAt });
    },
  });
}
