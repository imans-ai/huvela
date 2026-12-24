import { describe, expect, it, vi } from 'vitest';
import { hiringCase } from '../../../server/areas/journeys';
import { cancelRelationship, peoplePortAdapter } from '../../../server/areas/people';
import {
  addCandidacy, authoriseRequisitionDirectly, decide, draftOffer, draftRequisition, moveCandidacy, offer,
  openOpening, opening, peopleOfferHandover, recordOfferResponse, requisition, reviseOffer, savePipelineTemplate, saveSettings, sendOffer, submitOffer,
} from '../../../server/areas/recruiting';
import { registerOfferHandover } from '../../../server/areas/recruiting/ports';
import { decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { getDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { drainOutbox } from '../../../server/kernel/outbox';
import { runDue } from '../../../server/kernel/scheduler';
import { registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { expectAuditEvent, grantFor, type TestContext } from '../../support';
import { operatorsTerms, recruitingWorld } from './world';

registerDefaults('documents', documentsDefaults);

async function selection() {
  const clock = manualClock(Instant.parse('2030-02-01T12:00:00Z'));
  const w = await recruitingWorld({ clock });
  const { t, recruiter, marta } = w;
  await grantFor(t, recruiter, { capabilities: ['huvela.recruiting.view', 'huvela.recruiting.offers_manage', 'huvela.people.manage', 'huvela.hiring.view'], dataClasses: ['recruitment', 'candidate_pay', 'employment'], legalEntityIds: [w.le] });
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' });
  const pipeline = await savePipelineTemplate(t.ctx, { name: 'Selection', stages: [
    { kind: 'application', name: 'Application' }, { kind: 'decision', name: 'Decision' }, { kind: 'offer', name: 'Offer' },
  ] });
  const req = await draftRequisition(recruiter.ctx, operatorsTerms(w, { hiringManagerPersonId: marta.personId }));
  await authoriseRequisitionDirectly(recruiter.ctx, { id: req.id });
  const opened = await openOpening(recruiter.ctx, { requisitionId: req.id, templateId: pipeline.id });
  const detail = await opening(recruiter.ctx, { id: opened.id });
  const candidacy = await addCandidacy(recruiter.ctx, { openingId: opened.id, person: { legalName: 'Ana Candidata' }, duplicatesReviewed: true });
  await moveCandidacy(recruiter.ctx, { id: candidacy.id, stageId: detail.stages.find(stage => stage.kind === 'decision')!.id });
  await decide(w.manager.ctx, { candidacyId: candidacy.id, outcome: 'advance_to_offer', rationale: 'The evidence met the requirements.' });
  await moveCandidacy(recruiter.ctx, { id: candidacy.id, stageId: detail.stages.find(stage => stage.kind === 'offer')!.id });
  const { slotLines } = await requisition(recruiter.ctx, { id: req.id });
  return { ...w, clock, requisitionId: req.id, input: { candidacyId: candidacy.id, slotId: slotLines[0]!.id, amount: '2400.00', start: LocalDate.parse('2030-03-01'), expiresOn: LocalDate.parse('2030-02-15') } };
}

async function sent(w: Awaited<ReturnType<typeof selection>>) {
  const { recruiter, lead, input } = w;
  const draft = await draftOffer(recruiter.ctx, input);
  const submitted = await submitOffer(recruiter.ctx, { id: draft.id });
  const deciders: TestContext[] = [w.manager, lead];
  for (const decider of deciders) {
    const pending = (await pendingApprovals(decider.ctx, {})).find(item => item.caseId === submitted.approvalCaseId);
    if (pending) {
      await decideCase(decider.ctx, { caseId: pending.caseId, outcome: 'approved' }, { expectedVersion: pending.version });
      break;
    }
  }
  return sendOffer(recruiter.ctx, { id: draft.id });
}

describe('recruiting offers', () => {
  it('checks budget and version and restarts a pending approval on a pay increase', async () => {
    const { t, recruiter, input } = await selection();
    await expect(draftOffer(recruiter.ctx, { ...input, amount: '2700.00' })).rejects.toMatchObject({ details: { rule: 'above_budget' } });
    const draft = await expectAuditEvent(t, { action: 'recruiting.offer.drafted' }, () => draftOffer(recruiter.ctx, input));
    const submitted = await submitOffer(recruiter.ctx, { id: draft.id }, { expectedVersion: draft.version });
    await expect(reviseOffer(recruiter.ctx, { ...input, id: draft.id, amount: '2500.00' }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await reviseOffer(recruiter.ctx, { ...input, id: draft.id, amount: '2500.00' }, { expectedVersion: submitted.version });
    const revised = await offer(recruiter.ctx, { id: draft.id });
    expect(revised).toMatchObject({ state: 'pending_approval', revision: 2, terms: { amount: '2500.00' } });
    expect(revised.approvalCaseId).not.toBe(submitted.approvalCaseId);
  });

  it('declines a sent offer and releases its specific slot', async () => {
    const w = await selection();
    const row = await sent(w);
    await expectAuditEvent(w.t, { action: 'recruiting.offer.declined' }, () => recordOfferResponse(w.recruiter.ctx, { id: row.id, revision: row.revision, outcome: 'declined', reason: 'Accepted another proposal.' }));
    expect(await offer(w.recruiter.ctx, { id: row.id })).toMatchObject({ state: 'declined' });
    expect((await requisition(w.recruiter.ctx, { id: w.requisitionId })).slotLines[0]?.state).toBe('authorised');
  });

  it('expires a sent offer after the expiry day', async () => {
    const w = await selection();
    const row = await sent(w);
    w.clock.set(Instant.parse('2030-02-16T12:00:00Z'));
    await runDue(w.t.ctx);
    expect(await offer(w.recruiter.ctx, { id: row.id })).toMatchObject({ state: 'expired' });
    expect((await requisition(w.recruiter.ctx, { id: w.requisitionId })).slotLines[0]?.state).toBe('authorised');
  });

  it.each([true, false])('hands over once and reverses a cancelled pre-hire (Journeys: %s)', async (withJourneys) => {
    const w = await selection();
    const row = await sent(w);
    const view = await offer(w.recruiter.ctx, { id: row.id });
    expect(await getDocument(w.recruiter.ctx, { id: view.letterId! })).toMatchObject({ dataClass: 'candidate_pay' });
    const noPay = await w.t.asUser({ id: 'without-pay', name: 'Without pay' }, { permissions: ['huvela.recruiting.view', 'huvela.documents.view'] });
    await grantFor(w.t, noPay, { capabilities: ['huvela.recruiting.view', 'huvela.documents.view'], dataClasses: ['recruitment'], legalEntityIds: [w.le] });
    expect(await offer(noPay.ctx, { id: row.id })).toMatchObject({ terms: null, letterId: null });
    await expect(getDocument(noPay.ctx, { id: view.letterId! })).rejects.toMatchObject({ code: 'not_found' });
    const employment = vi.spyOn(w.t.people, 'employment').mockImplementation(peoplePortAdapter.employment);
    const restore = withJourneys ? () => {} : registerOfferHandover(peopleOfferHandover);
    try {
      const input = { id: row.id, revision: row.revision, outcome: 'accepted', means: 'signed_copy', evidence: { name: 'signed.pdf', bytes: new TextEncoder().encode('%PDF-1.7\n%%EOF\n') } } as const;
      const accepted = await expectAuditEvent(w.t, { action: 'recruiting.offer.accepted' }, () => recordOfferResponse(w.recruiter.ctx, input));
      expect(await recordOfferResponse(w.recruiter.ctx, input)).toEqual(accepted);
      const after = await offer(w.recruiter.ctx, { id: row.id });
      const relationshipId = withJourneys ? (await hiringCase(w.recruiter.ctx, { caseId: after.hiringCaseId! })).relationshipId! : row.id;
      await cancelRelationship(w.recruiter.ctx, { relationshipId, reason: 'Pre-hire will not start.' });
      await drainOutbox(w.t.ctx);
      expect(await offer(w.recruiter.ctx, { id: row.id })).toMatchObject({ state: 'voided' });
      expect((await requisition(w.recruiter.ctx, { id: w.requisitionId })).slotLines[0]?.state).toBe('authorised');
    }
    finally {
      restore();
      employment.mockRestore();
    }
  });
});
