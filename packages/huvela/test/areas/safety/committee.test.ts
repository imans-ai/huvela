import { expect, it } from 'vitest';
import { acknowledgeMinutes, committee, endSeat, openElection, openTerm, protectionFindings, recordResult, registerCandidacy, saveMeeting, seatMember } from '../../../server/areas/safety';
import { defaults } from '../../../server/areas/safety/defaults';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, manualClock, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

registerDefaults('access', accessDefaults);
if (defaults) registerDefaults('safety', defaults);
registerDefaults('documents', documentDefaults);

it('records a term and meeting for an authorized Establishment only', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.committee_manage', 'huvela.safety.committee_view'], dataClasses: ['employment'] });
  const entity = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, entity);
  const from = LocalDate.parse('2026-10-01');
  const until = LocalDate.parse('2027-09-30');
  const term = await expectAuditEvent(t, { action: 'safety.committee.term_opened' }, () => openTerm(t.ctx, { establishmentId, from, until, headcount: 19, riskGrade: 3 }));
  await expect(openTerm(t.ctx, { establishmentId, from, until, headcount: 19, riskGrade: 3 })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const meeting = await expectAuditEvent(t, { action: 'safety.committee.meeting_recorded' }, () => saveMeeting(t.ctx, { termId: term.id, on: from, topics: ['prevention'], attendance: [] }));
  expect(await committee(t.ctx, { establishmentId })).toMatchObject([{ id: term.id, meetings: [{ id: meeting.id, topics: ['prevention'] }] }]);
});

it('records the manual tally, provides the elected protection finding, and records paper minutes', async () => {
  const t = await createTestContext({ permissions: 'all', clock: manualClock(Instant.parse('2026-11-17T12:00:00Z')) });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.safety.committee_manage', 'huvela.safety.committee_view', 'huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['employment'] });
  const taxId = cnpjOf(fictionalCnpjRoot('fictional-committee'), 1);
  const { id: legalEntityId } = await createLegalEntity(t.ctx, { country: 'BR', taxId, legalName: 'Fictional Committee Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo') });
  const { id: establishmentId } = await createEstablishment(t.ctx, { legalEntityId, registrationNumber: taxId, headOffice: true, openedOn: LocalDate.parse('2020-01-01'), name: 'Fictional Plant', subdivision: 'SP' });
  const from = LocalDate.parse('2026-10-01');
  const until = LocalDate.parse('2027-09-30');
  const { relationshipId, personId } = t.people.addRelationship({ legalEntityId, establishmentId, start: LocalDate.parse('2025-10-01'), name: 'Fictional Candidate' });
  const member = await t.asUser({ id: 'elected-member' }, { permissions: ['huvela.safety.committee_view'] });
  await linkFor(t, member, personId);
  const term = await openTerm(t.ctx, { establishmentId, from, until, headcount: 25, riskGrade: 3 });
  const election = await openElection(t.ctx, { termId: term.id });
  const nomination = await registerCandidacy(t.ctx, { electionId: election.id, relationshipId, declaredOn: election.calendar.nominationsOpen });
  expect(nomination.recordedAt).toEqual(t.clock.now());
  const saved = await storeDocument(t.ctx, { legalEntityId, type: 'other', dataClass: 'employment', title: 'Fictional minutes',
    file: { name: 'minutes.html', bytes: new TextEncoder().encode('<p>Fictional minutes.</p>'), generated: 'text/html' },
  });
  const result = { electionId: election.id, on: election.calendar.vote, turnout: [1], votes: [{ relationshipId, count: 1 }], minutesId: saved.id };
  await expect(recordResult(t.ctx, { ...result, turnout: [0] })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expect(recordResult(t.ctx, result)).resolves.toMatchObject({ holders: [relationshipId], substitutes: [] });
  await expect(protectionFindings(t.ctx, { relationshipId, from, until })).resolves.toEqual([expect.objectContaining({ source: 'safety.committee', outcome: 'block', until: '2028-09-30' })]);
  await seatMember(t.ctx, { termId: term.id, relationshipId, from, seat: 'elected', place: 'holder' });
  const meeting = await saveMeeting(t.ctx, { termId: term.id, on: from, topics: ['harassment_prevention'], attendance: [personId], minutesId: saved.id });
  await expect(acknowledgeMinutes(t.ctx, { meetingId: meeting.id, paper: { personId: relationshipId, evidenceId: saved.id } })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expectAuditEvent(t, { action: 'safety.committee.minutes_acknowledged' }, () => acknowledgeMinutes(t.ctx, { meetingId: meeting.id, paper: { personId, evidenceId: saved.id } }));
  expect(await committee(member.ctx)).toMatchObject([{ meetings: [{ id: meeting.id, acknowledgementCount: 1 }] }]);
});

it('only opens the committee projection for the seat holder, and ends its Grant with the seat', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.safety.committee_manage', 'huvela.safety.committee_view'], dataClasses: ['employment'] });
  const entity = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, entity);
  const anotherSite = await testEstablishment(t, (await testLegalEntities(t, 1))[0]!);
  const from = LocalDate.parse('2026-10-01');
  const until = LocalDate.parse('2027-09-30');
  const member = await t.asUser({ id: 'committee-member' }, { permissions: ['huvela.safety.committee_view'] });
  const { personId, relationshipId } = t.people.addRelationship({ name: 'Fictional Member', legalEntityId: entity, establishmentId, start: from });
  await linkFor(t, member, personId);
  const term = await openTerm(t.ctx, { establishmentId, from, until, headcount: 10 });
  await openTerm(t.ctx, { establishmentId: anotherSite, from, until, headcount: 10 });
  const seat = await expectAuditEvent(t, { action: 'access.grant.issued' }, () => seatMember(t.ctx, { termId: term.id, from, relationshipId, seat: 'employer', place: 'holder' }));
  const view = await committee(member.ctx);
  expect(view.map(row => row.establishmentId)).toEqual([establishmentId]);
  for (const field of ['exams', 'restrictions', 'absences', 'complaints']) expect(view[0]).not.toHaveProperty(field);
  await expect(endSeat(t.ctx, { id: seat.id, reason: 'Resigned' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expectAuditEvent(t, { action: 'access.grant.ended' }, () => endSeat(t.ctx, { id: seat.id, reason: 'Resigned' }));
  expect(await committee(member.ctx)).toEqual([]);
});
