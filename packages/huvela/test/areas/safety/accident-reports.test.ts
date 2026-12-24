import { expect, it } from 'vitest';
import { accidentReportFor, accidentReports, decideReportability, draftAccidentReport, handOver, linkAbsence, markReady, recordReceipt, reportOccurrence, triage } from '../../../server/areas/safety';
import { accidentAttestationForFiling, transcribeAttestation } from '../../../server/areas/occupational-health';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { newId } from '../../../server/kernel/ids';
import { defineQuery } from '../../../server/kernel/http';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, manualClock, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor } from '../../support';

it('keeps decisions and preserves the chain without treating hand-over as completion', async () => {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(Instant.parse('2026-11-17T12:00:00Z')) });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage', 'huvela.safety.accident_reports_decide'], dataClasses: ['employment', 'health_occupational'] });
  const taxId = cnpjOf(fictionalCnpjRoot('safety-report-test'), 1);
  const { id: legalEntityId } = await createLegalEntity(t.ctx, { country: 'BR', taxId, legalName: 'Fictional Safety Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo') });
  const { id: establishmentId } = await createEstablishment(t.ctx, { legalEntityId, registrationNumber: taxId, headOffice: true, openedOn: LocalDate.parse('2020-01-01'), name: 'Fictional Site', subdivision: 'SP' });
  const { relationshipId } = t.people.addRelationship({ name: 'Fictional Worker', legalEntityId, start: LocalDate.parse('2025-01-01') });
  const { id: occurrenceId } = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hurt', on: LocalDate.parse('2026-11-13'), occurredAt: Instant.parse('2026-11-13T16:00:00Z'), account: 'Fictional account' });
  await triage(t.ctx, { id: occurrenceId, kind: 'accident', consequence: 'first_aid', potentialSeverity: 'high', parties: [{ relationshipId, injured: true, role: 'worker' }] });
  const scope = { occurrenceId, relationshipId };
  const decision = await decideReportability(t.ctx, { ...scope, decision: 'undetermined', basis: 'review_pending' });
  await expect(draftAccidentReport(t.ctx, { ...scope, kind: 'initial' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expectAuditEvent(t, { action: 'safety.accident_reportability.decided' }, () => decideReportability(t.ctx, { ...scope, decision: 'reportable', basis: 'work_accident' }));
  const { id } = await draftAccidentReport(t.ctx, { ...scope, kind: 'initial' });
  await expect(draftAccidentReport(t.ctx, { ...scope, kind: 'initial' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expect(markReady(t.ctx, { id }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expect(markReady(t.ctx, { id })).resolves.toMatchObject({ state: 'ready' });
  await handOver(t.ctx, { id, packageReference: 'DEMO-PACKAGE' });
  const [pending] = await accidentReports(t.ctx, scope);
  expect(pending).toMatchObject({ state: 'handed_over', clinicalSection: 'missing', receipt: null, dueOn: '2026-11-14' });
  await recordReceipt(t.ctx, { id, receipt: 'DEMO-RECEIPT' });
  const reopened = await draftAccidentReport(t.ctx, { ...scope, kind: 'reopening', at: Instant.parse('2026-11-17T11:00:00Z') });
  expect(reopened.initialReportId).toBe(id);
  const absenceId = newId();
  await linkAbsence(t.ctx, { id, relationshipId, absenceId });
  await expect(accidentReportFor(t.ctx, { relationshipId, absenceId })).resolves.toMatchObject({ id, state: 'receipt_recorded' });
  expect((await accidentReports(t.ctx, scope)).find(row => row.id === id)?.decisions).toEqual([
    expect.objectContaining({ decision: 'reportable', supersedesId: decision.id }),
    expect.objectContaining({ decision: 'undetermined', supersedesId: null }),
  ]);

  const clinicalCases = [
    { capabilities: ['huvela.safety.occurrences_manage'], dataClasses: ['health_occupational'] as const, allowed: false },
    { capabilities: ['huvela.occupational_health.attestation_transcribe'], dataClasses: ['health_clinical'] as const, allowed: true },
  ];
  for (const access of clinicalCases) {
    const reader = await t.asUser({ id: `clinical-reader-${access.allowed}` }, { permissions: 'all' });
    await grantFor(t, reader, { capabilities: access.capabilities, dataClasses: [...access.dataClasses] });
    const record = transcribeAttestation(reader.ctx, { reportId: id, heldByProvider: true });
    if (access.allowed) await expect(record).resolves.toMatchObject({ version: 1 });
    else await expect(record).rejects.toMatchObject({ code: 'no_access' });
  }
  const clinicalRead = defineQuery('test.accidentClinicalRead', ctx => accidentAttestationForFiling(ctx, { reportId: id }));
  await expect(clinicalRead(t.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
  expect((await accidentReports(t.ctx, { id }))[0]).toMatchObject({ clinicalSection: 'held_by_provider' });

  const deathAt = Instant.parse('2026-11-17T11:45:00Z');
  await markReady(t.ctx, { id: reopened.id });
  await handOver(t.ctx, { id: reopened.id, packageReference: 'DEMO-PACKAGE-2' });
  await recordReceipt(t.ctx, { id: reopened.id, receipt: 'DEMO-RECEIPT-2' });
  const death = await draftAccidentReport(t.ctx, { ...scope, kind: 'death', at: deathAt });
  expect((await accidentReports(t.ctx, { id: death.id }))[0]?.deadline).toMatchObject({ at: deathAt, source: 'Lei 8.213/1991, art. 22' });
  await expect(draftAccidentReport(t.ctx, { ...scope, kind: 'death', at: deathAt })).rejects.toMatchObject({ code: 'domain_rule_violated' });
});
