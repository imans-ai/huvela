/**
 * The `announcements` group of the intranet through its entry point (ADR 0142 as amended by owner
 * decision): enrolment at publication, late entry and leavers; opening only from the full view
 * after the notice; confirmation per version and its reset by a material edit; the notice flag from
 * the request, not from the current setting; the Follow-up List for the line manager (current
 * direct reports only) and for the publishing team (Grant population); the Acceptance column
 * through a fake and through the real `acceptanceStates`; the access log of every opening;
 * Attestations; readership; the purge of first opens 90 days after expiry; typed errors; audit
 * events; and the routes' access cases.
 */
import { readdirSync } from 'node:fs';
import type { PermissionCode } from '@imans/app-kit';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  WARNING_CODES, announcementDraft, checkPublication, confirmReading, confirmationCard, confirmations, disputeAttestation, feed, followUpSettings, myConfirmations,
  onPersonChanged, openAnnouncement, printableNotice, publication, publish, readership, recordAttestation, remindPending,
  saveAnnouncement, saveIssuer, sendSafetyAlert, setFollowUpDetail, submitForReview, teamConfirmations, withdrawAttestation,
} from '../../../server/areas/intranet';
import { type AcceptanceState, registerAcceptanceStates } from '../../../server/areas/intranet/ports';
import { intranetAnnouncementOpen, intranetReadConfirmation, intranetReadConfirmationRequest, intranetReadershipCounter } from '../../../server/areas/intranet/announcements/schema';
import { type AbsenceRef, registerAbsenceOverlay } from '../../../server/areas/people/ports';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { accessLog } from '../../../server/kernel/audit/schema';
import { catalogue, evaluateBoard } from '../../../server/kernel/analytics';
import { createPolicy } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import { inbox } from '../../../server/kernel/inbox';
import { myNotifications } from '../../../server/kernel/notifications';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { defineCommand } from '../../../server/kernel/http';
import { Instant, type LocalDate, manualClock } from '../../../server/kernel/time';
import myRoute from '../../../server/api/huvela/ui/intranet/me/confirmations.get';
import teamRoute from '../../../server/api/huvela/ui/intranet/team/confirmations.get';
import { listProfiles } from '../../../server/kernel/access';
import { accessAdministrator, auditEventsOf, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, testLegalEntities } from '../../support';
import { MANAUS, SAO_PAULO, type World, announcement, day, grantProfile, world } from './world';

registerDefaults('documents', documentsDefaults);

/** Monday 16 November 2026, 10:00 in São Paulo. */
const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const ALL_WARNINGS = [...WARNING_CODES];

/** What the people events do: reconcile one person's requests (a command of the test, audited by the area). */
const reconcile = defineCommand('intranet.testReconcile', async (ctx, input: { personId: Id; effectiveDate: LocalDate }) => onPersonChanged(ctx, input));

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
});

/**
 * The plant: a production coordinator at Manaus with ten operators reporting to them (two without a
 * sign-in), Ana at Manaus reporting to nobody, a former report of the coordinator now under another
 * manager, and a communicator whose Grant covers the first Legal Entity.
 */
async function plant(options: { readonly operators?: number } = {}) {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await ensureDefaults(w.t.ctx);
  await grantProfile(w.t, w.comms, 'intranet.communicator', [w.first]);
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  const coordinator = w.t.people.addRelationship({ name: 'Paulo Coordenador', legalEntityId: w.first, start: day('2020-01-01'), establishmentId: MANAUS });
  const other = w.t.people.addRelationship({ name: 'Olga Outra', legalEntityId: w.first, start: day('2020-01-01'), establishmentId: SAO_PAULO });
  const names = ['Abel', 'Bruna', 'Celso', 'Dora', 'Elias', 'Fabi', 'Gael', 'Helô', 'Iago', 'Júlia', 'Kátia', 'Lino'];
  const count = options.operators ?? 10;
  const operators = names.slice(0, count).map(name => w.t.people.addRelationship({
    name: `${name} Operador`, legalEntityId: w.first, start: day('2023-01-01'), establishmentId: MANAUS, managerId: coordinator.relationshipId,
  }));
  // A former report: reported to the coordinator until June, now under Olga at São Paulo.
  const moved = w.t.people.addRelationship({ name: 'Mara Transferida', legalEntityId: w.first, start: day('2021-01-01'), end: day('2026-06-30'), establishmentId: MANAUS, managerId: coordinator.relationshipId });
  w.t.people.addRelationship({ personId: moved.personId, legalEntityId: w.first, start: day('2026-07-01'), establishmentId: SAO_PAULO, managerId: other.relationshipId });
  const asUser = async (key: string, personId: Id, permissions: readonly PermissionCode[]) => {
    const context = await w.t.asUser({ id: `user-${key}`, name: key }, { permissions });
    await linkFor(w.t, context, personId);
    return context;
  };
  const manager = await asUser('coordinator', coordinator.personId, ['huvela.intranet.view', 'huvela.intranet.post', 'huvela.intranet.attest', 'huvela.team.use']);
  const formerManager = await asUser('other', other.personId, ['huvela.intranet.view', 'huvela.intranet.attest', 'huvela.team.use']);
  const readers = new Map<Id, Awaited<ReturnType<typeof asUser>>>();
  // The last two operators have no sign-in.
  for (const [index, operator] of operators.entries()) {
    if (index < count - 2) readers.set(operator.personId, await asUser(`op${index}`, operator.personId, ['huvela.intranet.view', 'huvela.self.use']));
  }
  const reader = (index: number) => readers.get(operators[index]!.personId)!;
  const analyst = await w.t.asUser({ id: 'user-analyst', name: 'analyst' }, { permissions: ['huvela.intranet.view', 'huvela.intranet.readership_view'] });
  await grantFor(w.t, analyst, { capabilities: ['huvela.intranet.readership_view'], legalEntityIds: [w.first] });
  return { ...w, clock, entity, coordinator, other, operators, moved, manager, formerManager, reader, analyst };
}

type Plant = Awaited<ReturnType<typeof plant>>;

async function approve(w: World, id: Id) {
  const draft = await announcementDraft(w.comms.ctx, { id });
  const status = await caseState(w.reviewer.ctx, { caseId: draft.review!.caseId });
  return decideCase(w.reviewer.ctx, { caseId: draft.review!.caseId, outcome: 'approved' }, { expectedVersion: status!.version });
}

/** A confirmation-required safety rule addressed to the Manaus plant, reviewed and published. */
async function safetyRule(w: Plant, input: { readonly policyId?: Id | null; readonly expiresAt?: Instant | null; readonly commonArea?: boolean } = {}) {
  const saved = await saveAnnouncement(w.comms.ctx, {
    issuerId: w.entity.id,
    ...announcement({ title: 'Uso obrigatório de protetor auricular', category: 'safety' }),
    audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] },
    readConfirmation: { required: true, dueDays: 5 },
    policyId: input.policyId ?? null,
    commonArea: input.commonArea ?? false,
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
  });
  await submitForReview(w.comms.ctx, { id: saved.id });
  await approve(w, saved.id);
  const draft = await announcementDraft(w.comms.ctx, { id: saved.id });
  return publish(w.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS }, { expectedVersion: draft.version });
}

const requestsOf = (w: Plant, publicationId: Id) => w.t.db.select().from(intranetReadConfirmationRequest)
  .where(and(eq(intranetReadConfirmationRequest.organizationId, w.t.organization.id), eq(intranetReadConfirmationRequest.publicationId, publicationId)));

const opensOf = (w: Plant) => w.t.db.select().from(intranetAnnouncementOpen).where(eq(intranetAnnouncementOpen.organizationId, w.t.organization.id));
const countersOf = (w: Plant) => w.t.db.select().from(intranetReadershipCounter).where(eq(intranetReadershipCounter.organizationId, w.t.organization.id));
const confirmationsOf = (w: Plant) => w.t.db.select().from(intranetReadConfirmation).where(eq(intranetReadConfirmation.organizationId, w.t.organization.id));

const states = (list: { readonly people: readonly { readonly label: { readonly name: string | null }; readonly state: string; readonly qualifier: string | null }[] }) => list.people
  .map(person => [person.label.name, person.state, person.qualifier]);

describe('what an announcement asks', () => {
  it('always passes review, and is refused for fewer than three people or once published', async () => {
    const w = await plant();
    const saved = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement({ category: 'safety' }),
      audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] },
      readConfirmation: { required: true },
    });
    const check = await checkPublication(w.comms.ctx, { id: saved.id });
    expect(check).toMatchObject({ reviewRequired: true, approved: false });
    expect(check.warnings.map(warning => warning.code)).toContain('needs_policy_document');
    await expect(publish(w.comms.ctx, { id: saved.id, acknowledged: ALL_WARNINGS })).rejects.toMatchObject({ details: { rule: 'review_pending' } });
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).asks).toMatchObject({ confirmationRequired: true, dueDays: 5, enrolment: 'due_date' });

    // Addressed to Bia alone: refused whatever is acknowledged.
    const few = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement({ title: 'Só para o Caio' }),
      audience: { groups: [[{ kind: 'legal_entity', values: [w.second] }]] },
      readConfirmation: { required: true },
    });
    expect((await checkPublication(w.comms.ctx, { id: few.id })).warnings.map(warning => warning.code)).toContain('fewer_than_three');
    await submitForReview(w.comms.ctx, { id: few.id });
    await approve(w, few.id);
    await expect(publish(w.comms.ctx, { id: few.id, acknowledged: ALL_WARNINGS }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'fewer_than_three' } });

    const published = await safetyRule(w);
    await expect(saveAnnouncement(w.comms.ctx, { id: published.id, ...announcement({ category: 'safety' }), readConfirmation: { required: false } }, { expectedVersion: published.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'confirmation_fixed' } });
    const plain = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Sem confirmação' }) });
    await publish(w.comms.ctx, { id: plain.id, acknowledged: ALL_WARNINGS });
    const after = await announcementDraft(w.comms.ctx, { id: plain.id });
    await expect(saveAnnouncement(w.comms.ctx, { id: plain.id, ...announcement({ title: 'Sem confirmação' }), readConfirmation: { required: true } }, { expectedVersion: after.version }))
      .rejects.toMatchObject({ details: { rule: 'confirmation_fixed' } });
    await expect(saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement(), readConfirmation: { required: true, dueDays: 0 } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'due_days_out_of_range' } });
    await expect(saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement(), policyId: w.first }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_policy' } });
  });
});

describe('enrolment', () => {
  it('asks every addressed Person at publication, with a due date and the notice stamped', async () => {
    const w = await plant();
    const published = await expectAuditEvent(w.t, { action: 'intranet.read_confirmation.requested', subject: { kind: 'intranet_publication' } }, () => safetyRule(w));
    const requests = await requestsOf(w, published.id);
    // Ana, the coordinator and ten operators; not the agency's worker (outside the Company Space),
    // the leaver, the starter, nor the transferred report now at São Paulo.
    expect(requests).toHaveLength(12);
    expect(requests.every(request => request.state === 'pending' && request.openStateShared && request.reason === 'publication')).toBe(true);
    expect(new Set(requests.map(request => request.dueOn)).size).toBe(1);
    expect(requests[0]!.dueOn > '2026-11-20').toBe(true);
    expect(requests.map(request => request.personId)).not.toContain(w.moved.personId);

    const notices = await myNotifications(w.reader(0).ctx, {});
    expect(notices.items.map(item => item.type)).toContain('intranet.confirmation_requested');
    // One notice: not the important one as well.
    expect(notices.items.map(item => item.type)).not.toContain('intranet.announcement_important');
    // The Inbox has the request; the feed puts it first.
    const items = (await inbox(w.reader(0).ctx, {})).items;
    expect(items.some(item => item.source === 'intranet.read_confirmations')).toBe(true);
    const page = await feed(w.reader(0).ctx, {});
    expect(page.confirmations.map(card => card.id)).toEqual([published.id]);
    expect(page.confirmations[0]!.confirmation).toMatchObject({ state: 'pending', shared: true });
  });

  it('asks a late entrant until enrol_until, and closes a leaver’s pending request as not applicable', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const late = w.t.people.addRelationship({ name: 'Nina Nova', legalEntityId: w.first, start: day('2026-11-17'), establishmentId: MANAUS });
    const leaving = w.t.people.addRelationship({ name: 'Otto Saindo', legalEntityId: w.first, start: day('2020-01-01'), end: day('2026-11-18'), establishmentId: MANAUS });
    // Otto was hired before the announcement in this story only through the fake: ask him first.
    await reconcile(w.t.ctx, { personId: leaving.personId, effectiveDate: day('2026-11-16') });
    expect((await requestsOf(w, published.id)).find(request => request.personId === leaving.personId)).toMatchObject({ state: 'pending', reason: 'late_entry' });

    w.clock.set(Instant.parse('2026-11-17T13:00:00Z'));
    await reconcile(w.t.ctx, { personId: late.personId, effectiveDate: day('2026-11-17') });
    expect((await requestsOf(w, published.id)).find(request => request.personId === late.personId)).toMatchObject({ state: 'pending', reason: 'late_entry' });

    w.clock.set(Instant.parse('2026-11-19T13:00:00Z'));
    await reconcile(w.t.ctx, { personId: leaving.personId, effectiveDate: day('2026-11-18') });
    expect((await requestsOf(w, published.id)).find(request => request.personId === leaving.personId)).toMatchObject({ state: 'not_applicable', closedReason: 'left_audience' });

    // After enrol_until nobody new is asked.
    w.clock.set(Instant.parse('2026-12-15T13:00:00Z'));
    const tooLate = w.t.people.addRelationship({ name: 'Pia Tardia', legalEntityId: w.first, start: day('2026-12-15'), establishmentId: MANAUS });
    await reconcile(w.t.ctx, { personId: tooLate.personId, effectiveDate: day('2026-12-15') });
    expect((await requestsOf(w, published.id)).find(request => request.personId === tooLate.personId)).toBeUndefined();
  });
});

describe('opening and confirming', () => {
  it('records an open only from the full view, after the notice, as a date', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const ana = w.reader(0);
    // Reading the card, the feed and the plain view is not an open.
    await feed(ana.ctx, {});
    await publication(ana.ctx, { id: published.id });
    await printableNotice(ana.ctx, { id: published.id }).catch(() => null);
    expect(await opensOf(w)).toEqual([]);

    await expect(openAnnouncement(ana.ctx, { id: published.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'notice_not_shown' } });
    const opened = await expectAuditEvent(w.t, { action: 'intranet.announcement.opened', subject: { kind: 'intranet_publication', id: published.id } },
      () => openAnnouncement(ana.ctx, { id: published.id, noticeShown: true }));
    expect(opened.recorded).toBe(true);
    expect(opened.publication.readConfirmation).toMatchObject({ state: 'pending', opened: true, asSeen: { state: 'opened_not_confirmed' } });
    expect((await openAnnouncement(ana.ctx, { id: published.id })).recorded).toBe(false);
    const rows = await opensOf(w);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.firstOpenedOn).toBe('2026-11-16');
    // The audit trail names nobody for an opening.
    const event = (await auditEventsOf(w.t)).find(item => item.action === 'intranet.announcement.opened')!;
    expect(event.subject.personId).toBeNull();
    expect(event.actor.kind).toBe('unattributed');
    // Somebody not addressed never opens it.
    await expect(openAnnouncement(w.comms.ctx, { id: published.id, noticeShown: true })).rejects.toMatchObject({ code: 'not_found' });
    const [counter] = await countersOf(w);
    expect(counter!.opened).toBe(1);
  });

  it('confirms the version asked, with the variant shown, and asks again after a material edit', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const reader = w.reader(1);
    const view = (await openAnnouncement(reader.ctx, { id: published.id, noticeShown: true, locale: 'en' })).publication;
    const confirmed = await expectAuditEvent(w.t, { action: 'intranet.read_confirmation.confirmed', subject: { kind: 'intranet_read_confirmation_request' } },
      () => confirmReading(reader.ctx, { publicationId: published.id, version: view.versionNumber, variant: view.locale, locale: 'en' }, { expectedVersion: view.readConfirmation!.version }));
    expect(confirmed.state).toBe('confirmed');
    const [record] = await confirmationsOf(w);
    expect(record).toMatchObject({ locale: 'pt-br', fallback: true, method: 'personal' });
    await expectImmutable(w.t, intranetReadConfirmation);
    await expect(confirmReading(reader.ctx, { publicationId: published.id, version: 1, variant: 'pt-br' }))
      .rejects.toMatchObject({ details: { rule: 'already_confirmed' } });
    await expect(confirmReading(w.reader(2).ctx, { publicationId: published.id, version: 1, variant: 'fr' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_variant' } });

    // A material edit asks everyone again, the confirmed person included; the old pending ones are superseded.
    const draft = await announcementDraft(w.comms.ctx, { id: published.id });
    await saveAnnouncement(w.comms.ctx, {
      id: published.id,
      ...announcement({ title: 'Uso obrigatório de protetor auricular e óculos', category: 'safety' }),
      audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] },
      changeKind: 'material',
      changeNote: 'Óculos também',
    }, { expectedVersion: draft.version });
    await submitForReview(w.comms.ctx, { id: published.id });
    await approve(w, published.id);
    const again = await announcementDraft(w.comms.ctx, { id: published.id });
    await publish(w.comms.ctx, { id: published.id, acknowledged: ALL_WARNINGS }, { expectedVersion: again.version });
    const requests = await requestsOf(w, published.id);
    const own = requests.filter(request => request.personId === w.operators[1]!.personId);
    expect(own.map(request => request.state).sort()).toEqual(['confirmed', 'pending']);
    expect(requests.filter(request => request.state === 'superseded')).toHaveLength(11);
    const second = (await openAnnouncement(reader.ctx, { id: published.id, noticeShown: true })).publication.readConfirmation!;
    expect(second).toMatchObject({ state: 'pending', versionNumber: 2 });
    await expect(confirmReading(reader.ctx, { publicationId: published.id, version: 1, variant: 'pt-br' }))
      .rejects.toMatchObject({ details: { rule: 'version_changed' } });
  });
});

describe('the Follow-up List', () => {
  it('gives the line manager current direct reports only, one state each, sorted by name, and logs the opening', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    await openAnnouncement(w.reader(0).ctx, { id: published.id, noticeShown: true });
    const view = (await openAnnouncement(w.reader(1).ctx, { id: published.id, noticeShown: true })).publication;
    await confirmReading(w.reader(1).ctx, { publicationId: published.id, version: view.versionNumber, variant: view.locale });
    await recordAttestation(w.manager.ctx, { publicationId: published.id, heldOn: day('2026-11-16'), place: 'Linha 2', locale: 'pt-br', personIds: [w.operators[2]!.personId] });
    const away = w.operators[3]!.relationshipId;
    cleanups.push(registerAbsenceOverlay({
      id: 'test.intranet-away',
      async away(_ctx, query) {
        const found = new Map<Id, AbsenceRef>();
        if (query.relationshipIds.includes(away)) found.set(away, { id: 'absence-1' as Id, from: day('2026-11-10'), to: day('2026-11-20'), toIsEstimate: false, coverage: 'full_day', label: null });
        return found;
      },
    }));

    const team = await teamConfirmations(w.manager.ctx, {});
    expect(team.announcements).toEqual([expect.objectContaining({ id: published.id, asked: 10, confirmed: 1, pending: 9 })]);
    const list = (await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!;
    expect(list).toMatchObject({ audience: 'manager', detail: true, policyLinked: false });
    expect(states(list)).toEqual([
      ['Abel Operador', 'opened_not_confirmed', null],
      ['Bruna Operador', 'confirmed', null],
      ['Celso Operador', 'told_in_person', null],
      ['Dora Operador', 'pending', 'paused'],
      ['Elias Operador', 'not_opened', null],
      ['Fabi Operador', 'not_opened', null],
      ['Gael Operador', 'not_opened', null],
      ['Helô Operador', 'not_opened', null],
      ['Iago Operador', 'pending', 'no_sign_in'],
      ['Júlia Operador', 'pending', 'no_sign_in'],
    ]);
    // Never the former report, never Ana (no manager), never a date.
    expect(JSON.stringify(list)).not.toMatch(/2026-11-16|openedOn|firstOpened/);
    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.rule, 'intranet.follow_up_manager')));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ dataClass: 'intranet_activity', query: { rows: 10 } });

    // The former manager of the transferred report sees nothing of the coordinator’s team, and the
    // person moved is not on the coordinator’s list.
    expect((await teamConfirmations(w.formerManager.ctx, { publicationId: published.id })).list!.people).toEqual([]);
    expect(list.people.map(person => person.personId)).not.toContain(w.moved.personId);
    // A reader without huvela.team.use is refused.
    await expect(teamConfirmations(w.reader(4).ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('gives the publishing team its Grant population, and the author with announce only their own', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const list = await confirmations(w.comms.ctx, { publicationId: published.id });
    expect(list.people).toHaveLength(12);
    expect(list.audience).toBe('publishers');
    expect(list.canRemind).toBe(true);
    const logged = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.rule, 'intranet.follow_up_author')));
    expect(logged).toHaveLength(1);

    // A readership holder whose Grant covers the second Legal Entity only sees nobody of the plant.
    const elsewhere = await w.t.asUser({ id: 'user-elsewhere', name: 'elsewhere' }, { permissions: ['huvela.intranet.view', 'huvela.intranet.readership_view'] });
    await grantFor(w.t, elsewhere, { capabilities: ['huvela.intranet.readership_view'], legalEntityIds: [w.second] });
    expect((await confirmations(elsewhere.ctx, { publicationId: published.id })).people).toEqual([]);
    // Holding announce without being the author is not enough.
    await expect(confirmations(w.reviewer.ctx, { publicationId: published.id })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_a_publisher' } });
    await expect(confirmations(w.reader(0).ctx, { publicationId: published.id })).rejects.toMatchObject({ code: 'no_permission' });

    const reminded = await expectAuditEvent(w.t, { action: 'intranet.read_confirmation.manual_reminder_sent', subject: { kind: 'intranet_publication', id: published.id } },
      () => remindPending(w.comms.ctx, { publicationId: published.id }));
    expect(reminded.reminded).toBe(12);
    await expect(remindPending(w.comms.ctx, { publicationId: published.id })).rejects.toMatchObject({ details: { rule: 'already_reminded' } });
  });

  it('hides the split at once when switched off, keeps the notice of the request, and shows it again only for later announcements', async () => {
    const w = await plant();
    const first = await safetyRule(w);
    await openAnnouncement(w.reader(0).ctx, { id: first.id, noticeShown: true });
    const owner = await w.t.asUser({ id: 'user-owner', name: 'owner' }, { permissions: ['huvela.intranet.configure'] });
    const before = await followUpSettings(owner.ctx, {});
    expect(before.organization).toEqual({ shown: true, version: 0 });
    await expectAuditEvent(w.t, { action: 'intranet.follow_up_setting.changed', subject: { kind: 'intranet_follow_up_setting' } },
      () => setFollowUpDetail(owner.ctx, { legalEntityId: null, shown: false }, { expectedVersion: 0 }));
    const hidden = (await teamConfirmations(w.manager.ctx, { publicationId: first.id })).list!;
    expect(hidden.detail).toBe(false);
    expect(new Set(hidden.people.map(person => person.state))).toEqual(new Set(['pending']));
    // The reader's notice is the one stamped on the request at publication.
    expect((await feed(w.reader(2).ctx, {})).confirmations[0]!.confirmation).toMatchObject({ shared: true });

    const second = await safetyRule(w);
    expect((await requestsOf(w, second.id)).every(request => !request.openStateShared)).toBe(true);
    expect((await publication(w.reader(2).ctx, { id: second.id })).readConfirmation).toMatchObject({ shared: false });
    // Without the opened detail the notice is not needed to open it.
    expect((await openAnnouncement(w.reader(2).ctx, { id: second.id })).recorded).toBe(true);

    await setFollowUpDetail(owner.ctx, { legalEntityId: null, shown: true }, { expectedVersion: 1 });
    expect((await teamConfirmations(w.manager.ctx, { publicationId: first.id })).list!.detail).toBe(true);
    const later = (await teamConfirmations(w.manager.ctx, { publicationId: second.id })).list!;
    expect(later.detail).toBe(false);
    expect(later.people.find(person => person.label.name === 'Celso Operador')).toMatchObject({ state: 'pending' });

    // A Legal Entity that turns it off hides it for its people.
    await setFollowUpDetail(owner.ctx, { legalEntityId: w.first, shown: false }, { expectedVersion: 0 });
    expect((await teamConfirmations(w.manager.ctx, { publicationId: first.id })).list!.detail).toBe(false);
    await expect(setFollowUpDetail(w.comms.ctx, { legalEntityId: null, shown: false })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('shows pending only below ten addressed people', async () => {
    const w = await plant({ operators: 5 });
    const published = await safetyRule(w);
    await openAnnouncement(w.reader(0).ctx, { id: published.id, noticeShown: true });
    const list = (await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!;
    expect(list.detail).toBe(false);
    expect(states(list).map(([, state]) => state)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
  });

  it('shows the Acceptance of a linked policy, read live, through a stand-in and through the documents kernel', async () => {
    const w = await plant();
    const documents = await w.t.asUser({ id: 'user-documents', name: 'documents' }, { permissions: 'all' });
    const policy = await createPolicy(documents.ctx, {
      legalEntityId: w.first,
      title: 'Regras de segurança da fábrica',
      text: 'Use os equipamentos de proteção do seu posto.',
      members: { list: [{ relationshipId: w.operators[0]!.relationshipId }, { relationshipId: w.operators[1]!.relationshipId }] },
    });
    const published = await safetyRule(w, { policyId: policy.id });
    const real = (await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!;
    expect(real.policyLinked).toBe(true);
    expect(real.people.map(person => [person.label.name, person.acceptance]).slice(0, 3)).toEqual([
      ['Abel Operador', 'pending'],
      ['Bruna Operador', 'pending'],
      ['Celso Operador', 'not_required'],
    ]);
    cleanups.push(registerAcceptanceStates(async (_ctx, input) => Object.fromEntries(input.personIds.map((id, index): [Id, AcceptanceState] => [id, index % 2 === 0 ? 'accepted' : 'pending']))));
    const faked = (await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!;
    expect(faked.people.map(person => person.acceptance).slice(0, 2)).toEqual(['accepted', 'pending']);
    expect((await publication(w.reader(0).ctx, { id: published.id })).readConfirmation!.policy).toMatchObject({ id: policy.id });
  });
});

describe('told in person', () => {
  it('records named reports, never oneself or another manager’s people, and can be disputed or withdrawn', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const target = w.operators[8]!;
    const session = await expectAuditEvent(w.t, { action: 'intranet.attestation.recorded', subject: { kind: 'intranet_attestation_session' } },
      () => recordAttestation(w.manager.ctx, { publicationId: published.id, heldOn: day('2026-11-16'), locale: 'pt-br', personIds: [target.personId, w.operators[0]!.personId] }));
    expect(session.attested).toBe(2);
    await expect(recordAttestation(w.manager.ctx, { publicationId: published.id, heldOn: day('2026-11-16'), locale: 'pt-br', personIds: [w.coordinator.personId] }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_for_yourself' } });
    await expect(recordAttestation(w.formerManager.ctx, { publicationId: published.id, heldOn: day('2026-11-16'), locale: 'pt-br', personIds: [w.operators[4]!.personId] }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'not_your_report' } });
    await expect(recordAttestation(w.manager.ctx, { publicationId: published.id, heldOn: day('2026-11-30'), locale: 'pt-br', personIds: [w.operators[4]!.personId] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'held_in_future' } });

    const list = async () => (await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!;
    expect((await list()).people.find(person => person.personId === target.personId)).toMatchObject({ state: 'told_in_person' });
    // The request stays pending: an Attestation never closes it.
    expect((await requestsOf(w, published.id)).find(request => request.personId === target.personId)!.state).toBe('pending');

    // Abel disputes it; the split comes back.
    const abel = w.reader(0);
    const mine = await myConfirmations(abel.ctx, {});
    expect(mine.pending.map(item => item.publicationId)).toEqual([published.id]);
    const attestation = mine.attestations[0]!;
    await expectAuditEvent(w.t, { action: 'intranet.attestation.disputed', subject: { kind: 'intranet_attestation', id: attestation.id } },
      () => disputeAttestation(abel.ctx, { id: attestation.id, text: 'Eu não estava na reunião.' }, { expectedVersion: attestation.version }));
    expect((await list()).people.find(person => person.personId === w.operators[0]!.personId)).toMatchObject({ state: 'not_opened' });
    await expect(disputeAttestation(w.reader(1).ctx, { id: attestation.id, text: 'x' })).rejects.toMatchObject({ details: { rule: 'not_your_attestation' } });
    // Somebody else's attestations are not on my page.
    expect((await myConfirmations(w.reader(1).ctx, {})).attestations).toEqual([]);
  });

  it('lets only whoever recorded it withdraw it', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    await recordAttestation(w.manager.ctx, { publicationId: published.id, heldOn: day('2026-11-16'), locale: 'pt-br', personIds: [w.operators[0]!.personId] });
    const attestation = (await myConfirmations(w.reader(0).ctx, {})).attestations[0]!;
    await expect(withdrawAttestation(w.formerManager.ctx, { id: attestation.id })).rejects.toMatchObject({ details: { rule: 'not_the_attester' } });
    await withdrawAttestation(w.manager.ctx, { id: attestation.id }, { expectedVersion: attestation.version });
    expect((await myConfirmations(w.reader(0).ctx, {})).attestations[0]).toMatchObject({ state: 'withdrawn' });
  });
});

describe('readership and retention', () => {
  it('counts live totals, freezes suppressed breakdowns, and deletes first opens 90 days after expiry', async () => {
    const w = await plant();
    const expiresAt = Instant.parse('2026-12-31T23:00:00Z');
    const published = await safetyRule(w, { expiresAt, commonArea: true });
    await openAnnouncement(w.reader(0).ctx, { id: published.id, noticeShown: true });
    const totals = (await readership(w.analyst.ctx, { publicationId: published.id })).totals;
    expect(totals).toMatchObject({ addressed: 12, signIn: 9, opened: 1, pending: 12, confirmedPersonal: 0, attested: 0 });
    await expect(readership(w.reader(0).ctx, { publicationId: published.id })).rejects.toMatchObject({ code: 'no_permission' });

    w.clock.set(Instant.plus(MONDAY, Duration.hours(73)));
    await runDue(w.t.ctx);
    const checkpoints = (await readership(w.analyst.ctx, { publicationId: published.id })).checkpoints;
    expect(checkpoints.map(item => [item.checkpoint, item.dimension])).toContainEqual(['day_3', 'legal_entity']);

    const organizationReader = await w.t.asUser({ id: 'checkpoint-reader' }, { permissions: ['huvela.intranet.readership_view'] });
    await grantFor(w.t, organizationReader, { capabilities: ['huvela.intranet.readership_view'] });
    const catalogueView = await catalogue(organizationReader.ctx, {});
    expect(catalogueView.releasedCells.filter(({ owner }) => owner === 'intranet').map(({ code }) => code)).toEqual(['intranet.readership']);
    expect(catalogueView.metrics.filter(({ owner }) => owner === 'intranet')).toEqual([]);
    const board = { code: 'intranet.insights', on: day('2026-11-19') };
    const tile = (await evaluateBoard(organizationReader.ctx, board)).tiles[0];
    if (tile?.kind !== 'released') throw new Error(JSON.stringify(tile));
    expect(tile.cells.cells).toContainEqual(expect.objectContaining({
      coordinates: expect.objectContaining({ checkpoint: 'day_3', measure: 'opened' }), state: 'value', value: 1,
    }));
    for (const cell of tile.cells.cells) {
      expect(Object.keys(cell.coordinates).sort()).toEqual(['announcement', 'checkpoint', 'dimension', 'group', 'measure']);
    }
    const wire = JSON.stringify(tile);
    expect(wire).not.toMatch(/person_?id|relationship_?id|intranet_activity|firstOpenedOn/i);
    for (const { personId } of w.operators) expect(wire).not.toContain(personId);
    expect((await evaluateBoard(w.analyst.ctx, board)).tiles[0]).toMatchObject({ kind: 'error', error: { code: 'no_access' } });
    const scoped = await evaluateBoard(organizationReader.ctx, { ...board, scope: { kind: 'unit', id: 'arbitrary-unit' } });
    expect(scoped.tiles[0]).toMatchObject({ kind: 'error', error: { code: 'unsupported' } });
    await openAnnouncement(w.reader(1).ctx, { id: published.id, noticeShown: true });
    expect((await readership(w.analyst.ctx, { publicationId: published.id })).totals.opened).toBe(2);
    expect((await evaluateBoard(organizationReader.ctx, board)).tiles[0]).toEqual(tile);

    // The printable notice of a common-area announcement is not an open.
    const notice = await printableNotice(w.reader(2).ctx, { id: published.id });
    expect(notice).toMatchObject({ title: 'Uso obrigatório de protetor auricular', shortPath: `/huvela/p/${published.id}` });

    w.clock.set(Instant.plus(expiresAt, Duration.hours(24 * 91)));
    await runDue(w.t.ctx);
    expect(await opensOf(w)).toEqual([]);
    const [counter] = await countersOf(w);
    expect(counter!.opened).toBe(2);
  });

  it('has no export, print or other format of the Follow-up List', () => {
    const root = join(__dirname, '../../../server/api/huvela/ui/intranet');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
      .flatMap(entry => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
    const routes = [...files(join(root, 'confirmations')), ...files(join(root, 'team'))].map(file => file.slice(root.length));
    expect(routes.filter(route => /export|csv|print|xlsx|pdf/i.test(route))).toEqual([]);
  });
});

describe('the urgent safety alert', () => {
  it('needs huvela.intranet.alert and a reason, and goes once', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    const owner = await w.t.asUser({ id: 'user-alert', name: 'alert' }, { permissions: ['huvela.intranet.alert', 'huvela.intranet.view'] });
    await expect(sendSafetyAlert(w.comms.ctx, { id: published.id, reason: 'Vazamento' })).rejects.toMatchObject({ code: 'no_permission' });
    await expect(sendSafetyAlert(owner.ctx, { id: published.id, reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    const sent = await expectAuditEvent(w.t, { action: 'intranet.safety_alert.sent', subject: { kind: 'intranet_publication', id: published.id } },
      () => sendSafetyAlert(owner.ctx, { id: published.id, reason: 'Vazamento de amônia na linha 2' }));
    expect(sent.recipients).toBeGreaterThan(0);
    await expect(sendSafetyAlert(owner.ctx, { id: published.id, reason: 'De novo' })).rejects.toMatchObject({ details: { rule: 'already_alerted' } });
  });
});

describe('access as data', () => {
  it('gives the intranet_activity class to no reference Access Profile', async () => {
    const w = await plant();
    const admin = await accessAdministrator(w.t);
    const profiles = await listProfiles(admin.ctx, {});
    expect(profiles.filter(profile => profile.isDefault).length).toBeGreaterThan(0);
    expect(profiles.filter(profile => profile.isDefault && profile.current.dataClasses.includes('intranet_activity')).map(profile => profile.key)).toEqual([]);
  });

  it('gives a former manager nothing, and the Home card and the Inbox only the reader’s own requests', async () => {
    const w = await plant();
    const published = await safetyRule(w);
    // Olga managed Mara until June only through the coordinator's line: today Mara reports to Olga,
    // and Olga sees Mara alone; the coordinator, her former manager, does not see her.
    const olga = await teamConfirmations(w.formerManager.ctx, {});
    expect(olga.announcements).toEqual([]);
    expect((await teamConfirmations(w.manager.ctx, { publicationId: published.id })).list!.people.map(person => person.personId)).not.toContain(w.moved.personId);

    const card = await confirmationCard(w.reader(0).ctx, {});
    expect(card).toMatchObject({ total: 1, items: [{ id: published.id, shared: true, policyLinked: false }] });
    expect((await confirmationCard(w.comms.ctx, {})).total).toBe(0);
    const item = (await inbox(w.reader(0).ctx, {})).items.find(entry => entry.source === 'intranet.read_confirmations')!;
    expect(item).toMatchObject({ link: `/huvela/feed/${published.id}?notice=1` });
    await confirmReading(w.reader(0).ctx, { publicationId: published.id, version: 1, variant: 'pt-br' });
    expect((await confirmationCard(w.reader(0).ctx, {})).total).toBe(0);
  });
});

describe('the routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/intranet/me/confirmations',
    route: myRoute,
    anotherOrganization: response => expect(response.body).toEqual({ pending: [], done: [], attestations: [] }),
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      await testLegalEntities(t, 1);
      return { query: {} };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/intranet/team/confirmations',
    route: teamRoute,
    anotherOrganization: response => expect(response.body).toEqual({ announcements: [], list: null }),
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      await testLegalEntities(t, 1);
      return { query: {} };
    },
  });
});
