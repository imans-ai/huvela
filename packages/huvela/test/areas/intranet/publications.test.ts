/**
 * The `publications` group of the intranet through its entry point: Issuer authority; drafts and
 * versions; review binding a version and restarting on a change, never decided by the author; a
 * schedule waiting for review; expiry and the Official archive; pins; language variants with a
 * labelled fallback; leavers and the Visibility Restriction in bylines; typed errors; audit events;
 * version conflicts; the warnings of `checkPublication`; the routes' access cases.
 */
import { describe, expect, it } from 'vitest';
import {
  announcementDraft, checkPublication, endIssuer, feed, issuers, pin, planning, publication, publish, saveAnnouncement, saveIssuer, submitForReview,
  withdraw,
} from '../../../server/areas/intranet';
import { registerNameVeil } from '../../../server/areas/people/ports';
import { caseState, decideCase, pendingApprovals } from '../../../server/kernel/approvals';
import { myNotifications } from '../../../server/kernel/notifications';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { runDue } from '../../../server/kernel/scheduler';
import { Duration } from '../../../server/kernel/quantities';
import { Instant, manualClock } from '../../../server/kernel/time';
import { intranetPublicationVariant, intranetPublicationVersion } from '../../../server/areas/intranet/publications/schema';
import publicationRoute from '../../../server/api/huvela/ui/intranet/publications/[id].get';
import publishRoute from '../../../server/api/huvela/ui/intranet/announcements/[id]/publish.post';
import { auditEventsOf, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, linkFor, testLegalEntities } from '../../support';
import { MANAUS, type World, announcement, day, grantProfile, world } from './world';

/** Monday 16 November 2026, 10:00 in São Paulo: inside working hours. */
const MONDAY = Instant.parse('2026-11-16T13:00:00Z');
const hours = (count: number) => Duration.hours(count);

async function monday() {
  const clock = manualClock(MONDAY);
  const w = await world({ clock });
  await grantProfile(w.t, w.comms, 'intranet.communicator', [w.first]);
  const entity = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel Indústria' });
  return { ...w, clock, entity };
}

type Monday = Awaited<ReturnType<typeof monday>>;

/** Approves the open review of an announcement as the reviewer. */
async function approve(w: World, id: string) {
  const draft = await announcementDraft(w.comms.ctx, { id: id as never });
  const status = await caseState(w.reviewer.ctx, { caseId: draft.review!.caseId });
  return decideCase(w.reviewer.ctx, { caseId: draft.review!.caseId, outcome: 'approved' }, { expectedVersion: status!.version });
}

/** An important announcement, reviewed and published now. */
async function publishedImportant(w: Monday, title: string) {
  const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title, priority: 'important' }) });
  const submitted = await submitForReview(w.comms.ctx, { id: saved.id });
  await approve(w, saved.id);
  const draft = await announcementDraft(w.comms.ctx, { id: saved.id });
  expect(draft).toMatchObject({ lifecycle: 'draft', approved: true });
  expect(submitted.approvalCaseId).not.toBeNull();
  return publish(w.comms.ctx, { id: saved.id }, { expectedVersion: draft.version });
}

describe('Issuers', () => {
  it('lets a communicator speak only for the Issuers a Grant covers', async () => {
    const w = await monday();
    expect((await issuers(w.comms.ctx, {})).items.map(item => item.name)).toEqual(['Taruvel Indústria']);
    await expect(saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.second, name: 'Taruvel Logística' }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'issuer_not_covered' } });
    await expect(saveIssuer(w.comms.ctx, { kind: 'organization', name: 'Grupo Taruvel' }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'issuer_not_covered' } });
    const ana = await w.user('ana');
    await expect(saveIssuer(ana.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'X' })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('refuses a second active Issuer for the same reference, an unknown reference, and ends one', async () => {
    const w = await monday();
    await expect(saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Again' }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'issuer_exists' } });
    await expect(saveIssuer(w.comms.ctx, { kind: 'establishment', referenceId: w.first, name: 'No such place' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_establishment' } });
    const ended = await expectAuditEvent(w.t, { action: 'intranet.issuer.ended', subject: { kind: 'intranet_issuer', id: w.entity.id } },
      () => endIssuer(w.comms.ctx, { id: w.entity.id }, { expectedVersion: w.entity.version }));
    expect(ended.active).toBe(false);
    expect((await issuers(w.comms.ctx, {})).items).toEqual([]);
    await expect(saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'issuer_ended' } });
  });
});

describe('announcements', () => {
  it('saves a draft in the Company Space, addressed by default to the Issuer’s Legal Entity, and publishes it', async () => {
    const w = await monday();
    const saved = await expectAuditEvent(w.t, { action: 'intranet.publication.created', subject: { kind: 'intranet_publication' } },
      () => saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() }));
    const draft = await announcementDraft(w.comms.ctx, { id: saved.id });
    expect(draft).toMatchObject({ lifecycle: 'draft', space: { builtIn: true }, issuer: { name: 'Taruvel Indústria' }, currentNumber: 1, reviewRequired: false, authority: 'communicator' });
    expect(draft.audienceVersion).not.toBeNull();

    const ana = await w.user('ana');
    await expect(publication(ana.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });

    await expectAuditEvent(w.t, { action: 'intranet.publication.published', subject: { kind: 'intranet_publication', id: saved.id } },
      () => publish(w.comms.ctx, { id: saved.id }, { expectedVersion: saved.version }));
    expect(await publication(ana.ctx, { id: saved.id })).toMatchObject({
      title: 'Recesso de fim de ano',
      bodyHtml: '<p>A empresa fecha entre o Natal e o Ano-Novo.</p>',
      issuer: { name: 'Taruvel Indústria' },
      byline: { name: 'Clara Comunicação', standing: 'current' },
      versionNumber: 1,
      fallback: false,
      askHr: null,
    });
    const withServices = await w.user('bia', ['huvela.intranet.view', 'huvela.services.for_me']);
    expect(await publication(withServices.ctx, { id: saved.id })).toMatchObject({
      askHr: { href: '/huvela/me/services', title: { key: 'huvela.services.offer.ask_hr' } },
    });
    // The Audience is the first Legal Entity's: someone of the second does not see it.
    const caio = await w.user('caio');
    await expect(publication(caio.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    await expectImmutable(w.t, intranetPublicationVersion);
    await expectImmutable(w.t, intranetPublicationVariant);
  });

  it('adds a version only when the content changes, and checks the version it edits', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() });
    const same = await saveAnnouncement(w.comms.ctx, { id: saved.id, ...announcement(), expiresAt: Instant.parse('2027-01-31T00:00:00Z') }, { expectedVersion: saved.version });
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).currentNumber).toBe(1);
    const revised = await saveAnnouncement(w.comms.ctx, { id: saved.id, ...announcement({ title: 'Recesso coletivo' }) }, { expectedVersion: same.version });
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).currentNumber).toBe(2);
    await expect(saveAnnouncement(w.comms.ctx, { id: saved.id, ...announcement({ title: 'Outra' }) }, { expectedVersion: same.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect(revised.version).toBe(same.version + 1);
    expect((await auditEventsOf(w.t)).map(event => event.action).filter(action => action.startsWith('intranet.publication.')))
      .toEqual(['intranet.publication.created', 'intranet.publication.changed', 'intranet.publication.revised']);
  });

  it('refuses what it cannot keep, with the field named', async () => {
    const w = await monday();
    const base = { issuerId: w.entity.id, ...announcement() };
    const cases: [Record<string, unknown>, string, string][] = [
      [{ category: 'gossip' }, 'invalid_input', 'unknown_category'],
      [{ variants: [] }, 'invalid_input', 'variant_required'],
      [{ variants: [{ locale: 'fr', title: 'Vacances', bodyHtml: '<p>x</p>' }], authoritativeLocale: 'fr' }, 'invalid_input', 'unknown_locale'],
      [{ variants: [{ locale: 'pt-br', title: ' ', bodyHtml: '<p>x</p>' }] }, 'invalid_input', 'title_required'],
      [{ variants: [{ locale: 'pt-br', title: 'Título', bodyHtml: '<script>alert(1)</script>' }] }, 'invalid_input', 'body_required'],
      [{ authoritativeLocale: 'en' }, 'invalid_input', 'authoritative_variant_missing'],
      [{ expiresAt: Instant.parse('2026-11-01T00:00:00Z') }, 'invalid_input', 'expiry_in_past'],
      [{ issuerId: null }, 'invalid_input', 'issuer_required'],
    ];
    for (const [change, code, rule] of cases) {
      await expect(saveAnnouncement(w.comms.ctx, { ...base, ...change } as never), rule).rejects.toMatchObject({ code, details: { rule } });
    }
  });

  it('keeps the body inside the App Shell’s allow-list', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement(),
      variants: [{ locale: 'pt-br', title: 'Aviso', bodyHtml: '<p onclick="steal()">Olá <b>equipe</b><script>x()</script></p>' }],
      audience: null,
    });
    await publish(w.comms.ctx, { id: saved.id });
    const bia = await w.user('bia');
    expect((await publication(bia.ctx, { id: saved.id })).bodyHtml).toBe('<p>Olá <strong>equipe</strong></p>');
  });

  it('withdraws with a reason, after which it is neither read nor edited', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() });
    const published = await publish(w.comms.ctx, { id: saved.id });
    await expect(withdraw(w.comms.ctx, { id: saved.id, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    await expectAuditEvent(w.t, { action: 'intranet.publication.withdrawn', subject: { kind: 'intranet_publication', id: saved.id } },
      () => withdraw(w.comms.ctx, { id: saved.id, reason: 'Data errada' }, { expectedVersion: published.version }));
    const ana = await w.user('ana');
    await expect(publication(ana.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(saveAnnouncement(w.comms.ctx, { id: saved.id, ...announcement() })).rejects.toMatchObject({ details: { rule: 'publication_withdrawn' } });
  });
});

describe('review', () => {
  it('requires authorization evidence and editorial review for an announcement showing children', async () => {
    const w = await monday();
    const input = { issuerId: w.entity.id, ...announcement(), showsChildren: true };
    await expect(saveAnnouncement(w.comms.ctx, input)).rejects.toMatchObject({ details: { rule: 'child_image_authorization_required' } });
    const saved = await saveAnnouncement(w.comms.ctx, { ...input, imageAuthorization: { reference: 'Guardian authorization on file' } });
    expect(await announcementDraft(w.comms.ctx, { id: saved.id })).toMatchObject({ showsChildren: true, reviewRequired: true });
    await expect(publish(w.comms.ctx, { id: saved.id })).rejects.toMatchObject({ details: { rule: 'review_pending' } });
  });
  it('reviews an important announcement by another communicator, never the author, and binds the version', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ priority: 'important' }) });
    await expect(publish(w.comms.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'review_pending' } });
    await expectAuditEvent(w.t, { action: 'intranet.publication.submitted', subject: { kind: 'intranet_publication', id: saved.id } },
      () => submitForReview(w.comms.ctx, { id: saved.id }));
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).lifecycle).toBe('in_review');
    expect(await pendingApprovals(w.comms.ctx, {})).toEqual([]);
    expect(await pendingApprovals(w.reviewer.ctx, {})).toHaveLength(1);
    const draft = await announcementDraft(w.comms.ctx, { id: saved.id });
    await expect(decideCase(w.comms.ctx, { caseId: draft.review!.caseId, outcome: 'approved' })).rejects.toBeTruthy();

    await approve(w, saved.id);
    const approved = await announcementDraft(w.comms.ctx, { id: saved.id });
    expect(approved).toMatchObject({ lifecycle: 'draft', approved: true, review: { state: 'approved' } });
    await publish(w.comms.ctx, { id: saved.id }, { expectedVersion: approved.version });

    // The readers addressed are told, once: a mandatory notification.
    const ana = await w.user('ana');
    const notices = await myNotifications(ana.ctx, {});
    expect(notices.items.filter(item => item.type === 'intranet.announcement_important')).toHaveLength(1);
  });

  it('restarts the review when the content changes, and approves the new version', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ priority: 'important' }) });
    await submitForReview(w.comms.ctx, { id: saved.id });
    const before = await announcementDraft(w.comms.ctx, { id: saved.id });
    const round = (await caseState(w.comms.ctx, { caseId: before.review!.caseId }))!.round;
    await saveAnnouncement(w.comms.ctx, { id: saved.id, ...announcement({ title: 'Mudou o texto', priority: 'important' }) }, { expectedVersion: before.version });
    const after = await announcementDraft(w.comms.ctx, { id: saved.id });
    expect(after).toMatchObject({ lifecycle: 'in_review', currentNumber: 2, approved: false });
    expect((await caseState(w.comms.ctx, { caseId: after.review!.caseId }))!.round).toBe(round + 1);
    await approve(w, saved.id);
    expect(await announcementDraft(w.comms.ctx, { id: saved.id })).toMatchObject({ approved: true, currentNumber: 2 });
  });

  it('sends every announcement of an Issuer that reviews all to review', async () => {
    const w = await monday();
    await saveIssuer(w.comms.ctx, { id: w.entity.id, kind: 'legal_entity', referenceId: w.first, name: w.entity.name, reviewAll: true }, { expectedVersion: w.entity.version });
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() });
    expect((await checkPublication(w.comms.ctx, { id: saved.id })).reviewRequired).toBe(true);
    await expect(publish(w.comms.ctx, { id: saved.id })).rejects.toMatchObject({ details: { rule: 'review_pending' } });
  });

  it('keeps a scheduled announcement waiting while its review is pending', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ priority: 'important' }) });
    const at = Instant.plus(MONDAY, hours(2));
    await publish(w.comms.ctx, { id: saved.id, at });
    expect(await announcementDraft(w.comms.ctx, { id: saved.id })).toMatchObject({ lifecycle: 'in_review', scheduledAt: at });
    w.clock.advance(hours(3));
    await runDue(w.t.ctx);
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('intranet.publication.schedule_waited');
    const ana = await w.user('ana');
    await expect(publication(ana.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    // Approved after its time: it waits for the author to publish it.
    await approve(w, saved.id);
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).lifecycle).toBe('draft');
    await publish(w.comms.ctx, { id: saved.id });
    expect(await publication(ana.ctx, { id: saved.id })).toMatchObject({ priority: 'important' });
  });

  it('publishes an approved schedule when its time comes', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ priority: 'important' }) });
    await publish(w.comms.ctx, { id: saved.id, at: Instant.plus(MONDAY, hours(2)) });
    await approve(w, saved.id);
    expect((await announcementDraft(w.comms.ctx, { id: saved.id })).lifecycle).toBe('scheduled');
    const ana = await w.user('ana');
    await expect(publication(ana.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    w.clock.advance(hours(2));
    await runDue(w.t.ctx);
    expect(await publication(ana.ctx, { id: saved.id })).toMatchObject({ title: 'Recesso de fim de ano' });
  });
});

describe('schedule, expiry and pins', () => {
  it('refuses a schedule in the past and an expiry before the publication', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement(), expiresAt: Instant.plus(MONDAY, hours(1)) });
    await expect(publish(w.comms.ctx, { id: saved.id, at: Instant.minus(MONDAY, hours(1)) })).rejects.toMatchObject({ details: { rule: 'schedule_in_past' } });
    await expect(publish(w.comms.ctx, { id: saved.id, at: Instant.plus(MONDAY, hours(2)) })).rejects.toMatchObject({ details: { rule: 'expiry_before_publication' } });
  });

  it('leaves the feed at expiry and stays on the Official list as archived', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement(), expiresAt: Instant.plus(MONDAY, hours(24)) });
    await publish(w.comms.ctx, { id: saved.id });
    const ana = await w.user('ana');
    expect((await feed(ana.ctx, { tab: 'all' })).items.map(item => item.id)).toEqual([saved.id]);
    w.clock.advance(hours(48));
    expect((await feed(ana.ctx, { tab: 'all' })).items).toEqual([]);
    expect((await feed(ana.ctx, { tab: 'official' })).items).toMatchObject([{ id: saved.id, archived: true }]);
    expect(await publication(ana.ctx, { id: saved.id })).toMatchObject({ archived: true });
  });

  it('pins important announcements only, within 30 days, three per Space', async () => {
    const w = await monday();
    const plain = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() });
    await publish(w.comms.ctx, { id: plain.id });
    const soon = Instant.plus(MONDAY, hours(24 * 7));
    await expect(pin(w.comms.ctx, { id: plain.id, until: soon })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'pin_not_important' } });
    const pinned: string[] = [];
    for (const title of ['Um', 'Dois', 'Três', 'Quatro']) pinned.push((await publishedImportant(w, title)).id);
    await expect(pin(w.comms.ctx, { id: pinned[0]! as never, until: Instant.plus(MONDAY, hours(24 * 31)) })).rejects.toMatchObject({ details: { rule: 'pin_too_long' } });
    for (const id of pinned.slice(0, 3)) {
      await expectAuditEvent(w.t, { action: 'intranet.publication.pinned', subject: { kind: 'intranet_publication', id } }, () => pin(w.comms.ctx, { id: id as never, until: soon }));
    }
    await expect(pin(w.comms.ctx, { id: pinned[3]! as never, until: soon })).rejects.toMatchObject({ details: { rule: 'too_many_pins' } });
    const ana = await w.user('ana');
    const page = await feed(ana.ctx, {});
    expect(page.pins.map(item => item.id).sort()).toEqual(pinned.slice(0, 3).sort());
    expect(page.items.map(item => item.id)).not.toContain(pinned[0]);
    w.clock.advance(hours(24 * 8));
    expect((await feed(ana.ctx, {})).pins).toEqual([]);
  });
});

describe('language variants', () => {
  it('gives the reader their language, else the authoritative variant labelled as a fallback', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement(),
      variants: [
        { locale: 'pt-br', title: 'Recesso de fim de ano', bodyHtml: '<p>Fechamos no Natal.</p>' },
        { locale: 'en', title: 'Year-end break', bodyHtml: '<p>We close at Christmas.</p>' },
      ],
    });
    await publish(w.comms.ctx, { id: saved.id });
    const ana = await w.user('ana');
    expect(await publication(ana.ctx, { id: saved.id, locale: 'en' })).toMatchObject({ title: 'Year-end break', locale: 'en', fallback: false, locales: ['en', 'pt-br'] });
    expect(await publication(ana.ctx, { id: saved.id, locale: 'es' })).toMatchObject({ title: 'Recesso de fim de ano', locale: 'pt-br', fallback: true });
    expect((await feed(ana.ctx, { locale: 'es' })).items[0]).toMatchObject({ fallback: true, excerpt: 'Fechamos no Natal.' });
  });
});

describe('leavers and the Visibility Restriction', () => {
  it('names an author who left by initials, and hides one under a restriction as a colleague', async () => {
    const w = await monday();
    const temp = w.t.people.addRelationship({ name: 'Rita Temporária', legalEntityId: w.first, start: day('2024-01-01'), end: day('2026-11-30'), establishmentId: null });
    const tempUser = await w.t.asUser({ id: 'user-temp', name: 'Rita' }, { permissions: ['huvela.intranet.view', 'huvela.intranet.post', 'huvela.intranet.announce'] });
    await linkFor(w.t, tempUser, temp.personId);
    await grantFor(w.t, tempUser, { capabilities: ['huvela.intranet.announce'], legalEntityIds: [w.first] });
    const saved = await saveAnnouncement(tempUser.ctx, { issuerId: w.entity.id, ...announcement() });
    await publish(tempUser.ctx, { id: saved.id });
    const ana = await w.user('ana');
    expect((await publication(ana.ctx, { id: saved.id })).byline).toMatchObject({ standing: 'current', name: 'Rita Temporária' });

    w.clock.set(Instant.parse('2026-12-02T13:00:00Z'));
    expect((await publication(ana.ctx, { id: saved.id })).byline).toMatchObject({ standing: 'former' });
    // A former worker reads nothing any more.
    await expect(publication(tempUser.ctx, { id: saved.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await feed(tempUser.ctx, {})).items).toEqual([]);

    const unregister = registerNameVeil({ id: 'test.intranet-restriction', veiled: async (_ctx, ids) => new Set(ids.filter(id => id === temp.personId)) });
    try {
      expect((await publication(ana.ctx, { id: saved.id })).byline).toEqual({ personId: temp.personId, name: null, standing: 'restricted' });
    }
    finally {
      unregister();
    }
  });
});

describe('checkPublication', () => {
  it('counts whom it addresses and warns about people outside the Space, the hour and collisions', async () => {
    const w = await monday();
    const safety = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement({ category: 'safety' }),
      audience: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] },
    });
    const check = await checkPublication(w.comms.ctx, { id: safety.id });
    // Ana is addressed; the agency's external worker at the plant is outside the Company Space; the
    // leaver and the starter have no relationship today.
    expect(check.addressed).toBe(1);
    expect(check.warnings).toEqual([{ code: 'outside_space', params: { count: 1 } }]);
    await expect(publish(w.comms.ctx, { id: safety.id })).rejects.toMatchObject({ details: { rule: 'unacknowledged_warnings' } });
    await publish(w.comms.ctx, { id: safety.id, acknowledged: ['outside_space'] });

    const evening = Instant.parse('2026-11-16T23:00:00Z');
    const other = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Outro aviso' }) });
    expect((await checkPublication(w.comms.ctx, { id: other.id, at: evening })).warnings.map(warning => warning.code)).toEqual(['outside_working_hours']);
    const sameAudience = await saveAnnouncement(w.comms.ctx, {
      issuerId: w.entity.id,
      ...announcement({ title: 'Mesmo público' }),
      audience: null,
    });
    const third = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Terceiro' }), audience: null });
    await publish(w.comms.ctx, { id: sameAudience.id });
    expect((await checkPublication(w.comms.ctx, { id: third.id })).warnings.map(warning => warning.code)).toEqual(['collision']);
  });

  it('lists what the communicator speaks for on the planning page', async () => {
    const w = await monday();
    const one = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Agendado' }) });
    await publish(w.comms.ctx, { id: one.id, at: Instant.plus(MONDAY, hours(24)) });
    const two = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement({ title: 'Em revisão', priority: 'important' }) });
    await submitForReview(w.comms.ctx, { id: two.id });
    const view = await planning(w.comms.ctx, {});
    expect(view.items.map(item => [item.title, item.lifecycle])).toEqual([['Em revisão', 'in_review'], ['Agendado', 'scheduled']]);
  });
});

describe('the routes', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/intranet/publications/[id]',
    route: publicationRoute,
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      const [entity] = await testLegalEntities(t, 1);
      const issuer = await saveIssuer(t.ctx, { kind: 'organization', name: 'Empresa' });
      const saved = await saveAnnouncement(t.ctx, { issuerId: issuer.id, ...announcement(), audience: { groups: [[{ kind: 'legal_entity', values: [entity!] }]] } });
      await publish(t.ctx, { id: saved.id, acknowledged: ['audience_size', 'outside_working_hours'] });
      return { params: { id: saved.id } };
    },
  });

  it('answers a version conflict on publish with 409', async () => {
    const w = await monday();
    const saved = await saveAnnouncement(w.comms.ctx, { issuerId: w.entity.id, ...announcement() });
    const response = await w.comms.request(publishRoute, { method: 'POST', params: { id: saved.id }, body: {}, headers: { 'if-match': '"9"' } });
    expect(response).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
  });
});
