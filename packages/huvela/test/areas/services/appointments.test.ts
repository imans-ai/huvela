import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { openExam } from '../../../server/areas/occupational-health';
import { createPerson, draftRelationship, movementApplied, relationshipKind } from '../../../server/areas/people';
import { book, cancelAppointment, convene, deskCalendar, myAppointments, recordOutcome, registerAppointmentType, reschedule, saveAppointmentType, saveAvailability, saveBlock, saveDesk, slots } from '../../../server/areas/services';
import { privacy } from '../../../server/areas/services/privacy';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { approveDisposal, executeDisposal, proposeDisposal, registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent, testLegalEntities } from '../../support';
import { defineCommand } from '../../../server/kernel/http';
import { placementFacts } from '../people/placement';

const at = Instant.parse;
const on = LocalDate.parse;
const range = { from: on('2026-11-17'), to: on('2026-11-17') };
let unregister: () => void;
beforeAll(() => {
  unregister = registerProcessingDeclarations(privacy.map(declaration => ({ module: 'services', declaration })));
});
afterAll(() => unregister());

async function world() {
  const clock = manualClock(at('2026-11-16T14:00Z'));
  const t = await createTestContext({ clock, permissions: 'all' });
  const [entity] = await testLegalEntities(t, 1);
  const add = (name: string) => t.people.addRelationship({ name, legalEntityId: entity!, start: on('2022-01-01') });
  const hr = add('HR agent');
  const person = add('Worker');
  const other = add('Other worker');
  const admin = await t.asUser({ id: 'admin' }, { permissions: ['huvela.services.configure'] });
  const agent = await t.asUser({ id: 'agent' }, { permissions: ['huvela.services.handle', 'huvela.health_occupational.read'] });
  const worker = await t.asUser({ id: 'worker' }, { permissions: ['huvela.self.use'] });
  const second = await t.asUser({ id: 'second' }, { permissions: ['huvela.self.use'] });
  await linkFor(t, agent, hr.personId);
  await linkFor(t, worker, person.personId);
  await linkFor(t, second, other.personId);
  const { profile } = await grantFor(t, agent, { capabilities: ['huvela.services.handle'], dataClasses: ['employment', 'health_occupational'], legalEntityIds: [entity!] });
  await saveDesk(admin.ctx, { key: 'hr', name: 'HR', profiles: [profile.key], members: [hr.personId] });
  return { t, clock, admin, agent, worker, second, person, other, hr, entity: entity! };
}

it('rechecks slots, protects buffers across types and releases claims on reschedule and cancellation', async () => {
  const w = await world();
  const type = { desk: 'hr', label: 'Office hours', minutes: 20, buffer: 10, modes: ['phone'] as const };
  await saveAppointmentType(w.admin.ctx, { ...type, key: 'office' });
  await saveAppointmentType(w.admin.ctx, { ...type, key: 'payroll' });
  await saveAvailability(w.agent.ctx, { desk: 'hr', establishmentId: await establishment(w), weekday: 2, start: '09:00', end: '11:00', zone: 'America/Sao_Paulo', validFrom: range.from });
  const input = { typeKey: 'office', relationshipId: w.person.relationshipId, start: at('2026-11-17T12:00Z'), mode: 'phone' as const };
  const first = await expectAuditEvent(w.t, { action: 'services.appointment.booked' }, () => book(w.worker.ctx, input));
  const competing = { ...input, typeKey: 'payroll', relationshipId: w.other.relationshipId, start: at('2026-11-17T12:15Z') };
  await expect(book(w.second.ctx, competing)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { reason: 'slot_unavailable' } });
  expect((await slots(w.second.ctx, { ...range, ...competing })).map(slot => slot.start)).not.toContain(competing.start);
  await expect(reschedule(w.worker.ctx, { id: first.id, start: at('2026-11-17T13:00Z') }, { expectedVersion: 99 })).rejects.toMatchObject({ code: 'version_conflict' });
  await reschedule(w.worker.ctx, { id: first.id, start: at('2026-11-17T13:00Z') }, { expectedVersion: first.version });
  const next = await book(w.second.ctx, competing);
  await cancelAppointment(w.second.ctx, { id: next.id, reason: 'Schedule changed' });
  expect(await myAppointments(w.second.ctx, {})).toMatchObject([{ state: 'cancelled', cancellationReason: 'Schedule changed' }]);
  expect(await myAppointments(w.worker.ctx, {})).toMatchObject([{ id: first.id, start: at('2026-11-17T13:00Z'), state: 'booked' }]);
  const calendar = await deskCalendar(w.agent.ctx, range);
  expect(calendar).toContainEqual(expect.objectContaining({ kind: 'appointment', start: at('2026-11-17T13:00Z') }));
  expect(calendar.find(item => item.detail?.id === first.id)?.detail).not.toHaveProperty('reason');
  w.clock.set(at('2026-11-17T14:00Z'));
  await recordOutcome(w.agent.ctx, { id: first.id, state: 'completed', note: 'Private follow-up' });
  expect(JSON.stringify(await myAppointments(w.worker.ctx, {}))).not.toContain('Private follow-up');
});

it('removes blocked time from the same slot projection used for convening', async () => {
  const w = await world();
  await saveAppointmentType(w.admin.ctx, { desk: 'hr', label: 'Office hours', key: 'office', minutes: 30, modes: ['phone'] });
  await saveAvailability(w.agent.ctx, { desk: 'hr', establishmentId: await establishment(w), weekday: 2, start: '09:00', end: '11:00', zone: 'America/Sao_Paulo', validFrom: range.from });
  await saveBlock(w.agent.ctx, { desk: 'hr', start: at('2026-11-17T12:00Z'), end: at('2026-11-17T12:30Z') });
  const input = { typeKey: 'office', relationshipId: w.person.relationshipId, start: at('2026-11-17T12:30Z'), mode: 'phone' as const };
  const booked = await convene(w.agent.ctx, input);
  await expect(cancelAppointment(w.worker.ctx, { id: booked.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await expect(reschedule(w.worker.ctx, { id: booked.id, start: at('2026-11-17T13:00Z') })).resolves.toMatchObject({ rescheduleRequested: true });
});

it('proposes disposal a year after the appointment and removes just that appointment through a batch', async () => {
  const w = await world();
  await saveAppointmentType(w.admin.ctx, { desk: 'hr', label: 'Office hours', key: 'office', minutes: 30, modes: ['phone'] });
  await saveAvailability(w.agent.ctx, { desk: 'hr', establishmentId: await establishment(w), weekday: 2, start: '09:00', end: '11:00', zone: 'America/Sao_Paulo', validFrom: range.from });
  const booked = await book(w.worker.ctx, { typeKey: 'office', relationshipId: w.person.relationshipId, start: at('2026-11-17T12:00Z'), mode: 'phone' });
  const privacyOfficer = await w.t.asUser({ id: 'privacy' }, { permissions: ['huvela.privacy.manage', 'huvela.disposal.approve'] });
  w.clock.set(at('2027-11-16T15:00Z'));
  expect(await proposeDisposal(privacyOfficer.ctx, {})).toBeNull();
  w.clock.set(at('2027-11-17T15:00Z'));
  const batch = await proposeDisposal(privacyOfficer.ctx, {});
  expect(batch?.clockedItems).toMatchObject([{ item: { id: booked.id }, dueOn: '2027-11-17' }]);
  await expect(executeDisposal(privacyOfficer.ctx, { batchId: batch!.id })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  await approveDisposal(privacyOfficer.ctx, { batchId: batch!.id }, { expectedVersion: batch!.version });
  await expectAuditEvent(w.t, { action: 'services.appointment.disposed' }, () => executeDisposal(privacyOfficer.ctx, { batchId: batch!.id }));
  expect(await deskCalendar(w.agent.ctx, range)).toEqual([]);
});

const endRelationship = defineCommand('services.testEndAppointmentRelationship', async (ctx, data: z.infer<typeof movementApplied.data>) => {
  await publish(ctx, movementApplied, { subject: { kind: relationshipKind, id: data.relationshipId }, data });
  await recordTestAuditEvent(ctx);
});

it('cancels future appointments after termination and passes the opaque reference to a registered owner', async () => {
  const w = await world();
  const onOutcome = vi.fn(async () => {});
  const unregister = registerAppointmentType({ key: 'exam', label: 'Private exam', ownerModule: 'occupational-health', desk: 'hr',
    dataClass: 'health_occupational', minutes: 30, modes: ['phone'], onOutcome });
  try {
    await saveAvailability(w.agent.ctx, { desk: 'hr', establishmentId: await establishment(w), weekday: 2, start: '09:00', end: '11:00', zone: 'America/Sao_Paulo', validFrom: range.from });
    const ownerRef = newId();
    const input = { typeKey: 'exam', relationshipId: w.person.relationshipId, start: at('2026-11-17T12:00Z'), mode: 'phone' as const, ownerRef };
    await expect(convene(w.agent.ctx, { ...input, reason: 'Not for Services' })).rejects.toMatchObject({ code: 'invalid_input' });
    const booked = await convene(w.agent.ctx, input);
    expect(await myAppointments(w.worker.ctx, {})).toMatchObject([{ label: null, typeKey: null, companyInitiated: true }]);
    expect(await myAppointments(w.second.ctx, {})).toEqual([]);
    const effectiveDate = on('2026-11-16');
    w.t.people.addRelationship({ ...w.person, end: effectiveDate });
    await endRelationship(w.t.ctx, { movementId: newId(), relationshipId: w.person.relationshipId, personId: w.person.personId,
      legalEntityId: w.entity, effectiveDate, type: 'termination', reasonClass: null, factGroups: [], correctsMovementId: null, batchId: null });
    await drainOutbox(w.t.ctx);
    expect(await myAppointments(w.worker.ctx, {})).toMatchObject([{ id: booked.id, state: 'cancelled' }]);
    expect(onOutcome).toHaveBeenCalledExactlyOnceWith(expect.anything(), { appointmentId: booked.id, ownerRef, state: 'cancelled' });
  }
  finally { unregister(); }
});

async function establishment(w: Awaited<ReturnType<typeof world>>) {
  const { createEstablishment } = await import('../../../server/kernel/structure');
  const result = await createEstablishment(w.t.ctx, { legalEntityId: w.entity, registrationNumber: '123456789', name: 'Head office', timeZone: TimeZone.parse('America/Sao_Paulo'), openedOn: on('2022-01-01') });
  return result.id;
}

it('convenes a real occupational exam without putting clinical data in Services', async () => {
  const w = await world();
  const clinician = await w.t.asUser({ id: 'clinician' }, { permissions: ['huvela.services.handle', 'huvela.occupational_health.exams_manage', 'huvela.health_occupational.read'] });
  const clinicianPerson = w.t.people.addRelationship({ name: 'Clinician', legalEntityId: w.entity, start: on('2022-01-01') });
  await linkFor(w.t, clinician, clinicianPerson.personId);
  const { profile } = await grantFor(w.t, clinician, { capabilities: ['huvela.services.handle', 'huvela.occupational_health.exams_manage'], dataClasses: ['employment', 'health_occupational'] });
  await saveDesk(w.admin.ctx, { key: 'occupational_health', name: 'Clinic', profiles: [profile.key], members: [clinicianPerson.personId] });
  await saveAvailability(clinician.ctx, { desk: 'occupational_health', establishmentId: await establishment(w), weekday: 2,
    start: '09:00', end: '11:00', zone: 'America/Sao_Paulo', validFrom: range.from });
  await grantFor(w.t, w.t, { capabilities: ['huvela.people.manage', 'huvela.people.view'] });
  const person = await createPerson(w.t.ctx, { civilIdentity: { legalName: 'Fictional Exam Worker', givenNames: 'Fictional', familyNames: 'Exam Worker', birthDate: on('1990-01-01') } });
  const start = on('2026-10-01');
  const draft = await draftRelationship(w.t.ctx, { personId: person.id, legalEntityId: w.entity, kind: 'employee', start,
    contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(w.t, w.entity) });
  const relationshipId = draft.relationship.id;
  w.t.people.addPerson({ personId: person.id, name: 'Fictional Exam Worker' });
  w.t.people.addRelationship({ personId: person.id, relationshipId, legalEntityId: w.entity, name: 'Fictional Exam Worker', start });
  const reader = await w.t.asUser({ id: 'exam-worker' }, { permissions: ['huvela.self.use'] });
  await linkFor(w.t, reader, person.id);
  const input = { relationshipId, purpose: 'periodic', anchor: 'opening', dueOn: range.from } as const;
  const exam = await openExam(clinician.ctx, input);
  const booked = await convene(clinician.ctx, { typeKey: 'occupational-health.exam', relationshipId: input.relationshipId, ownerRef: exam.id,
    start: at('2026-11-17T12:00Z'), mode: 'in_person' });
  expect(await openExam(clinician.ctx, input)).toMatchObject({ id: exam.id, state: 'scheduled' });
  const own = await myAppointments(reader.ctx, {});
  expect(own).toMatchObject([{ id: booked.id, label: null, typeKey: null, companyInitiated: true }]);
  expect(JSON.stringify(own)).not.toContain(exam.id);
  await cancelAppointment(clinician.ctx, { id: booked.id });
  expect(await openExam(clinician.ctx, input)).toMatchObject({ id: exam.id, state: 'required' });
});
