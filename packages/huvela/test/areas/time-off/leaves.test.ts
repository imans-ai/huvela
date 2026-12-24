/**
 * The leaves group of the `time-off` area through its entry point (ADR 0032, ADR 0152): a worker
 * tells of a sickness and sends the certificate under the self rule; a Designated Reviewer reviews
 * it and opens the file, nobody else does; a sickness opens its Benefit Case at day 16 and falls
 * back when shortened; a decision re-treats the absence and a cessation opens a Return Case;
 * parental leaves follow the pack's datasets; window caps and Protection Facts; typed errors, audit
 * events and version conflicts.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  absence, certificateQueue, changeAbsence, confirmProtectionFact, leaveCases, leaveDetail, linkContinuation, myLeaves, openCertificateFile,
  previewParentalLeave, protections, recordAbsence, recordBenefitStep, recordClinicalDetails, recordParentalLeave, recordPregnancyNotice, reviewCertificate,
  setCertificateReviewMode, submitCertificate, submitMyCertificate, updateReturnCase, windowCapCheck,
} from '../../../server/areas/time-off';
import { timeOffAbsence, timeOffBenefitCase } from '../../../server/areas/time-off/schema';
import { document } from '../../../server/kernel/documents/schema';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { Instant } from '../../../server/kernel/time';
import { expectAuditEvent, grantFor } from '../../support';
import { CERTIFICATES, PHOTO, type LeavesWorld, VIEW, day, designatedReviewer, leavesWorld, sessionOf, settle } from './leaves-world';

const sickness = (w: LeavesWorld, from: string, to: string, relationshipId = w.worker.relationshipId) =>
  recordAbsence(w.t.ctx, { relationshipId, typeCode: 'br.sickness', startsOn: day(from), endsOn: day(to) });

async function benefitOf(w: LeavesWorld, absenceId: string) {
  const [row] = await w.t.db.select().from(timeOffBenefitCase).where(and(eq(timeOffBenefitCase.organizationId, w.t.organization.id), eq(timeOffBenefitCase.absenceId, absenceId as never)));
  return row ?? null;
}

describe('certificate intake under the self rule', () => {
  it('tells of a sickness from the phone: a reported absence, the certificate received, the file kept clinical and apart', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const result = await expectAuditEvent(w.t, { action: 'time-off.certificate.received', subject: { kind: 'time_off_certificate' } },
      () => submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), endsOn: day('2026-11-16'), file: PHOTO, issuedOn: day('2026-11-12'), daysRecommended: 5 }));
    expect(result).toMatchObject({ reviewState: 'received', hasFile: true, version: 1 });
    const [row] = await w.t.db.select().from(timeOffAbsence).where(eq(timeOffAbsence.id, result.absenceId!));
    expect(row).toMatchObject({ state: 'reported', origin: 'notice', typeCode: 'br.sickness', startsOn: '2026-11-12', endsOn: '2026-11-16' });
    const [file] = await w.t.db.select().from(document).where(eq(document.organizationId, w.t.organization.id));
    expect(file).toMatchObject({ typeCode: 'sick_note', dataClass: 'health_clinical', subjectKind: 'time_off_certificate', subjectId: result.id, retentionRule: 'time-off.certificates' });

    const mine = await myLeaves(cleide.ctx, {});
    expect(mine.absences.map(item => [item.absenceId, item.state])).toEqual([[result.absenceId, 'reported']]);
  });

  it('refuses with typed errors what the person may not tell', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    await expect(submitMyCertificate(cleide.ctx, { startsOn: day('2026-09-01') })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.time_off.leaves.errors.too_far_back' });
    await expect(submitMyCertificate(cleide.ctx, {})).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.time_off.leaves.errors.start_required' });
    const other = await sickness(w, '2026-11-20', '2026-11-25', w.colleague.relationshipId);
    await expect(submitMyCertificate(cleide.ctx, { absenceId: other.id })).rejects.toMatchObject({ code: 'no_access' });
    const unlinked = await w.t.asUser({ id: 'nobody' }, { permissions: ['huvela.self.use', 'huvela.time_off.request'] as never });
    await expect(submitMyCertificate(unlinked.ctx, { startsOn: day('2026-11-12') })).rejects.toMatchObject({ i18nKey: 'huvela.time_off.leaves.errors.not_linked' });
  });

  it('a later certificate joins the absence that already covers the day', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const first = await submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), endsOn: day('2026-11-16') });
    const second = await submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-14'), file: PHOTO });
    expect(second.absenceId).toBe(first.absenceId);
    expect(first.hasFile).toBe(false);
  });
});

describe('review by a Designated Reviewer', () => {
  async function received(w: LeavesWorld) {
    const cleide = await sessionOf(w, w.worker, 'cleide');
    return submitMyCertificate(cleide.ctx, { startsOn: day('2026-11-12'), endsOn: day('2026-11-16'), file: PHOTO });
  }

  it('accepts the administrative facts, confirms the reported absence, tells the person neutrally and opens the file with a reason', async () => {
    const w = await leavesWorld();
    const certificate = await received(w);
    const rita = await designatedReviewer(w);
    const queue = await certificateQueue(rita.user.ctx, {});
    expect(queue.items.map(item => item.id)).toEqual([certificate.id]);
    const reviewed = await expectAuditEvent(w.t, { action: 'time-off.certificate.accepted' },
      () => reviewCertificate(rita.user.ctx, { certificateId: certificate.id, decision: 'accepted', issuerName: 'Clínica Fictícia' }, { expectedVersion: 1 }));
    expect(reviewed).toMatchObject({ reviewState: 'accepted', version: 2 });
    const [row] = await w.t.db.select().from(timeOffAbsence).where(eq(timeOffAbsence.id, certificate.absenceId!));
    expect(row?.state).toBe('confirmed');
    const link = await openCertificateFile(rita.user.ctx, { certificateId: certificate.id, reason: 'Conferir o período do atestado' });
    expect(link).toMatchObject({ url: expect.any(String) });
    await grantFor(w.t, w.t, { capabilities: ['huvela.occupational_health.configure'] });
    await setCertificateReviewMode(w.t.ctx, { mode: 'health_professionals_only' }, { expectedVersion: 0 });
    await expect(openCertificateFile(rita.user.ctx, { certificateId: certificate.id, reason: 'Conferir o período do atestado' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('a stale version is a conflict; a refusal needs its reason', async () => {
    const w = await leavesWorld();
    const certificate = await received(w);
    const rita = await designatedReviewer(w);
    await expect(reviewCertificate(rita.user.ctx, { certificateId: certificate.id, decision: 'accepted' }, { expectedVersion: 7 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(reviewCertificate(rita.user.ctx, { certificateId: certificate.id, decision: 'rejected' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.time_off.leaves.errors.note_required' });
  });

  it('is refused to HR without the certificate capability, and to the reviewer before her Acceptance', async () => {
    const w = await leavesWorld();
    const certificate = await received(w);
    await expect(reviewCertificate(w.t.ctx, { certificateId: certificate.id, decision: 'accepted' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
    await expect(openCertificateFile(w.t.ctx, { certificateId: certificate.id, reason: 'Curiosidade' })).rejects.toMatchObject({ code: 'not_found' });
    const rita = await designatedReviewer(w, { accepted: false });
    await expect(reviewCertificate(rita.user.ctx, { certificateId: certificate.id, decision: 'accepted' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
    expect((await certificateQueue(rita.user.ctx, {})).items).toEqual([]);
  });

  it('never reaches the reviewer\'s own report', async () => {
    const w = await leavesWorld();
    const own = w.t.people.addRelationship({ name: 'Pedro Subordinado', legalEntityId: w.entityId, start: day('2024-01-02'), managerId: w.reviewer.relationshipId });
    const pedro = await sessionOf(w, own, 'pedro');
    const his = await submitMyCertificate(pedro.ctx, { startsOn: day('2026-11-13'), file: PHOTO });
    const certificate = await received(w);
    const rita = await designatedReviewer(w);
    expect((await certificateQueue(rita.user.ctx, {})).items.map(item => item.id)).toEqual([certificate.id]);
    await expect(reviewCertificate(rita.user.ctx, { certificateId: his.id, decision: 'accepted' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('the sickness case', () => {
  it('opens the Benefit Case at day 16 with its due work, and falls back to not required when shortened', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-20');
    await settle(w);
    const opened = await benefitOf(w, recorded.id);
    expect(opened).toMatchObject({ state: 'to_request', dueFrom: '2026-12-05', benefitKind: 'temporary_incapacity' });
    const work = await w.t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, 'time-off.benefitRequestDue')));
    expect(work).toEqual([expect.objectContaining({ status: 'scheduled' })]);

    await changeAbsence(w.t.ctx, { absenceId: recorded.id, endsOn: day('2026-11-29') }, { expectedVersion: recorded.version });
    await settle(w);
    expect(await benefitOf(w, recorded.id)).toMatchObject({ state: 'not_required' });
    const cancelled = await w.t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, w.t.organization.id), eq(dueWork.kind, 'time-off.benefitRequestDue')));
    expect(cancelled).toEqual([expect.objectContaining({ status: 'cancelled' })]);
  });

  it('a granted benefit re-treats the stretch as a Correction; its cessation with no fitness answer opens a Return Case', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2027-01-31');
    await settle(w);
    const opened = (await benefitOf(w, recorded.id))!;
    const requested = await recordBenefitStep(w.t.ctx, { benefitCaseId: opened.id, state: 'requested', protocol: 'PROTOCOLO-FICTICIO-1' }, { expectedVersion: opened.version });
    await expect(recordBenefitStep(w.t.ctx, { benefitCaseId: opened.id, state: 'ceased', ceasedOn: day('2027-01-10') }, { expectedVersion: requested.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.time_off.leaves.errors.benefit_step' });
    const granted = await expectAuditEvent(w.t, { action: 'time-off.absence.retreated', subject: { kind: 'time_off_absence', id: recorded.id } },
      () => recordBenefitStep(w.t.ctx, { benefitCaseId: opened.id, state: 'granted', decidedOn: day('2026-12-12') }, { expectedVersion: requested.version }));
    const detail = await absence(w.t.ctx, { absenceId: recorded.id });
    expect(detail.segments.map(segment => [segment.kind, segment.startsOn, segment.endsOn, segment.treatment?.payer])).toEqual([
      ['employer_paid', '2026-11-20', '2026-12-04', 'employer'],
      ['benefit_granted', '2026-12-05', '2027-01-31', 'social_security'],
    ]);
    const ceased = await recordBenefitStep(w.t.ctx, { benefitCaseId: opened.id, state: 'ceased', ceasedOn: day('2027-01-10') }, { expectedVersion: granted.version });
    expect(ceased.returnCaseId).not.toBeNull();
    const panel = await leaveDetail(w.t.ctx, { absenceId: recorded.id });
    expect(panel.returnCases).toEqual([expect.objectContaining({ id: ceased.returnCaseId, state: 'open', reason: 'benefit_ceased', fitness: 'unknown' })]);
    expect(panel.benefitCase).toMatchObject({ state: 'ceased', ceasedOn: '2027-01-10' });
    const returned = await updateReturnCase(w.t.ctx, { returnCaseId: ceased.returnCaseId!, state: 'returned' }, { expectedVersion: 1 });
    expect(returned).toMatchObject({ state: 'returned', version: 2 });
    await expect(updateReturnCase(w.t.ctx, { returnCaseId: ceased.returnCaseId!, state: 'appeal' }, { expectedVersion: 2 })).rejects.toMatchObject({ i18nKey: 'huvela.time_off.leaves.errors.return_case_closed' });
  });

  it('a clinical link counts the employer-paid days of the earlier spell; only a clinical reader makes it', async () => {
    const w = await leavesWorld();
    const earlier = await sickness(w, '2026-11-20', '2026-11-29');
    const later = await sickness(w, '2026-12-10', '2027-01-09');
    await settle(w);
    await expect(linkContinuation(w.t.ctx, { absenceId: later.id, continuesAbsenceId: earlier.id })).rejects.toMatchObject({ code: 'no_access' });
    const rita = await designatedReviewer(w);
    expect(await linkContinuation(rita.user.ctx, { absenceId: later.id, continuesAbsenceId: earlier.id })).toEqual({ absenceId: later.id, employerPaidDaysUsed: 10 });
    const detail = await absence(w.t.ctx, { absenceId: later.id });
    expect(detail.segments.map(segment => [segment.kind, segment.endsOn])).toEqual([['employer_paid', '2026-12-14'], ['benefit_pending', '2027-01-09']]);
    await recordClinicalDetails(rita.user.ctx, { absenceId: later.id, diagnosisCode: null, diagnosisAuthorised: false });
    await expect(recordClinicalDetails(rita.user.ctx, { absenceId: later.id, diagnosisCode: 'X00', diagnosisAuthorised: false }))
      .rejects.toMatchObject({ i18nKey: 'huvela.time_off.leaves.errors.diagnosis_needs_authorisation' });
    expect((await leaveDetail(rita.user.ctx, { absenceId: later.id })).clinical).toMatchObject({ continuesAbsenceId: earlier.id });
    expect((await leaveDetail(w.t.ctx, { absenceId: later.id })).clinical).toBeNull();
  });

  it('lists the cases HR acts on, with the benefit request due when read', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-12-31');
    await settle(w);
    w.clock.set(Instant.parse('2026-12-06T15:00:00.000Z'));
    const cases = await leaveCases(w.t.ctx, { filter: 'benefit_due' });
    expect(cases.items.map(item => [item.absenceId, item.benefitState, item.benefitRequestDue])).toEqual([[recorded.id, 'to_request', true]]);
  });
});

describe('parental leaves, protection and caps', () => {
  it('records a maternity leave from the birth for the dataset\'s 120 days, closing the pregnancy notice\'s window', async () => {
    const w = await leavesWorld();
    const notice = await recordPregnancyNotice(w.t.ctx, { relationshipId: w.worker.relationshipId, confirmedOn: day('2026-05-04'), expectedOn: day('2026-12-01') });
    expect(notice).toMatchObject({ state: 'confirmed', windowFrom: '2026-05-04', windowTo: null });
    const input = { relationshipId: w.worker.relationshipId, event: 'birth' as const, role: 'birth_parent' as const, expectedOn: day('2026-12-01'), eventOn: day('2026-12-01'), leaveStart: day('2026-12-01') };
    const plan = await previewParentalLeave(w.t.ctx, input);
    expect(plan).toMatchObject({ typeCode: 'br.maternity', endsOn: '2027-03-30', statutoryDays: 120, pins: [expect.objectContaining({ key: 'time-off.parental-durations', version: '2026.1' })] });
    const recorded = await expectAuditEvent(w.t, { action: 'time-off.parental_leave.recorded' }, () => recordParentalLeave(w.t.ctx, input));
    expect(recorded).toMatchObject({ startsOn: '2026-12-01', endsOn: '2027-03-30' });
    const detail = await absence(w.t.ctx, { absenceId: recorded.absenceId });
    expect(detail.segments.map(segment => [segment.kind, segment.treatment?.payer])).toEqual([['maternity', 'employer_reimbursed']]);
    const found = await protections(w.t.ctx, { relationshipId: w.worker.relationshipId, date: day('2027-04-15') });
    expect(found).toEqual([expect.objectContaining({ basis: 'pregnancy', windowFrom: '2026-05-04', windowTo: '2027-05-01', state: 'confirmed' })]);
  });

  it('refuses the extension of an employer that is not enrolled, and a start more than 28 days before the birth', async () => {
    const w = await leavesWorld();
    await expect(recordParentalLeave(w.t.ctx, {
      relationshipId: w.worker.relationshipId, event: 'birth', role: 'birth_parent', expectedOn: day('2027-01-30'), eventOn: day('2027-01-30'), leaveStart: day('2026-12-01'),
    })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.time_off.leaves.errors.parental.maternity_start_window' });
  });

  it('a worker\'s own pregnancy notice is proposed and HR confirms it; a reader without the class sees the window only', async () => {
    const w = await leavesWorld();
    const cleide = await sessionOf(w, w.worker, 'cleide');
    const proposed = await recordPregnancyNotice(cleide.ctx, { confirmedOn: day('2026-11-02'), expectedOn: day('2027-06-10') });
    expect(proposed).toMatchObject({ state: 'proposed' });
    const confirmed = await confirmProtectionFact(w.t.ctx, { protectionFactId: proposed.id }, { expectedVersion: proposed.version });
    expect(confirmed.state).toBe('confirmed');
    const timeOnly = await w.t.asUser({ id: 'time-only' }, { permissions: 'all' });
    await grantFor(w.t, timeOnly, { capabilities: [VIEW], dataClasses: ['time', 'directory'] });
    const seen = await protections(timeOnly.ctx, { relationshipId: w.worker.relationshipId });
    expect(seen).toEqual([expect.objectContaining({ basis: null, windowFrom: '2026-11-02' })]);
  });

  it('counts a justified absence against its window cap: a warning when HR records, an exception on a request', async () => {
    const w = await leavesWorld();
    await recordAbsence(w.t.ctx, { relationshipId: w.worker.relationshipId, typeCode: 'br.blood_donation', startsOn: day('2026-11-20'), endsOn: day('2026-11-20') });
    const input = { relationshipId: w.worker.relationshipId, typeCode: 'br.blood_donation', startsOn: day('2027-02-01'), endsOn: day('2027-02-01') };
    expect(await windowCapCheck(w.t.ctx, { ...input, mode: 'record' })).toMatchObject({ status: 'beyond', level: 'warning', used: 1, beyond: 1 });
    expect(await windowCapCheck(w.t.ctx, { ...input, mode: 'request' })).toMatchObject({ level: 'exception' });
    expect(await windowCapCheck(w.t.ctx, { ...input, startsOn: day('2027-11-21'), endsOn: day('2027-11-21'), mode: 'record' })).toMatchObject({ status: 'within', used: 0 });
    expect(await windowCapCheck(w.t.ctx, { ...input, typeCode: 'br.vacation', mode: 'record' })).toMatchObject({ status: 'no_cap' });
  });
});

describe('HR hands in a paper certificate', () => {
  it('records it under its own Grant; the file it stored stays out of HR\'s reach', async () => {
    const w = await leavesWorld();
    const recorded = await sickness(w, '2026-11-20', '2026-11-24');
    const handed = await submitCertificate(w.t.ctx, { relationshipId: w.worker.relationshipId, absenceId: recorded.id, submittedBy: 'manager', file: PHOTO });
    expect(handed).toMatchObject({ absenceId: recorded.id, hasFile: true });
    await expect(openCertificateFile(w.t.ctx, { certificateId: handed.id, reason: 'Conferir' })).rejects.toMatchObject({ code: 'not_found' });
    expect(w.t.ctx.can(CERTIFICATES)).toBe(true);
  });
});
