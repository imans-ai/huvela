import { describe, expect, it } from 'vitest';
import { appointRepresentative, announcementDraft, castPollVote, confirmGuidelines, createRepresentativeBoard, decideBoardRemoval, endAppointment, feed, guidelines, openAnnouncement, planning, poll, publication, publish, representativeBoards, saveAnnouncement, saveIssuer, savePoll, savePost, spaces, submitForReview } from '../../../server/areas/intranet';
import { createPerson } from '../../../server/areas/people';
import { caseState, decideCase } from '../../../server/kernel/approvals';
import { Instant, manualClock } from '../../../server/kernel/time';
import { grantFor } from '../../support';
import { announcement, day, world } from './world';

const NOW = Instant.parse('2026-11-16T13:00:00Z');
const LATER = Instant.parse('2026-11-20T13:00:00Z');

describe('intranet boards and polls', () => {
  it('lists representative names without returning their person identifiers', async () => {
    const w = await world({ clock: manualClock(NOW) });
    const hr = await w.t.asUser({ id: 'hr', name: 'HR' }, { permissions: ['huvela.people.manage'] });
    await grantFor(w.t, hr, { capabilities: ['huvela.people.manage'] });
    const { id: personId } = await createPerson(hr.ctx, {
      civilIdentity: { legalName: 'Ana Prado', givenNames: 'Ana', familyNames: 'Prado', birthDate: day('1988-03-04') },
    });
    w.t.people.addRelationship({ personId, name: 'Ana Prado', legalEntityId: w.first, start: day('2022-03-01') });
    const manager = await w.user('caio', ['huvela.intranet.boards_manage']);
    const board = await createRepresentativeBoard(manager.ctx, { name: 'Workers’ representation', bodyKind: 'workers_representation', legalEntityId: w.first });
    const appointment = await appointRepresentative(manager.ctx, { spaceId: board.id, personId, startsOn: day('2026-11-01'), sourceDocument: 'Appointment 12' });
    const listed = (await representativeBoards(manager.ctx, {})).items[0]?.appointments[0];
    expect(listed).toMatchObject({ id: appointment.id, personName: 'Ana Prado' });
    expect(listed).not.toHaveProperty('personId');
  });

  it('shows only reviewed welcome content at pre-hire and preserves language fallback', async () => {
    const w = await world({ clock: manualClock(NOW) });
    const issuer = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel' });
    const { id } = await saveAnnouncement(w.comms.ctx, {
      ...announcement(), issuerId: issuer.id, welcomeVisible: true, audience: null,
      variants: [...announcement().variants, { locale: 'en', title: 'Welcome', bodyHtml: '<p>Your first day.</p>' }],
    });
    const privateNews = await saveAnnouncement(w.comms.ctx, { ...announcement(), issuerId: issuer.id });
    await publish(w.comms.ctx, { id: privateNews.id, at: LATER, acknowledged: ['collision'] });
    expect((await planning(w.comms.ctx, { from: day('2026-11-20'), to: day('2026-11-20') })).items).toEqual(expect.arrayContaining([expect.objectContaining({ id: privateNews.id, lifecycle: 'scheduled', day: '2026-11-20' })]));
    await submitForReview(w.comms.ctx, { id });
    const caseId = (await announcementDraft(w.comms.ctx, { id })).review!.caseId;
    await decideCase(w.reviewer.ctx, { caseId, outcome: 'approved' }, { expectedVersion: (await caseState(w.reviewer.ctx, { caseId }))!.version });
    await publish(w.comms.ctx, { id, acknowledged: [] });
    const cases = [
      { key: 'starter', spaces: ['welcome'], sees: true },
      { key: 'ana', spaces: ['company', 'welcome'], sees: true },
      { key: 'leaver', spaces: [], sees: false },
    ] as const;
    for (const example of cases) {
      const viewer = await w.user(example.key, ['huvela.intranet.view']);
      expect((await spaces(viewer.ctx, {})).items.map(item => item.kind)).toEqual(example.spaces);
      expect((await feed(viewer.ctx, { locale: 'en' })).items.map(item => item.title)).toEqual(example.sees ? ['Welcome'] : []);
      if (example.key === 'starter') {
        expect(await publication(viewer.ctx, { id, locale: 'es' })).toMatchObject({ locale: 'pt-br', fallback: true, commentsOpen: false, canReportAttachments: false });
        await expect(publication(viewer.ctx, { id: privateNews.id })).rejects.toMatchObject({ code: 'not_found' });
      }
    }
  });

  it('lets appointed representatives publish without recording opens or accepting confirmation', async () => {
    const w = await world({ clock: manualClock(NOW) });
    const manager = await w.user('caio', ['huvela.intranet.view', 'huvela.intranet.boards_manage']);
    const board = await createRepresentativeBoard(manager.ctx, { name: 'Workers’ representation', bodyKind: 'workers_representation', legalEntityId: w.first });
    const rep = await w.user('ana');
    await confirmGuidelines(rep.ctx, { version: (await guidelines(rep.ctx, {})).version });
    const post = { spaceId: board.id, bodyHtml: '<p>Open meeting next Tuesday.</p>' };
    await expect(savePost(rep.ctx, post)).rejects.toMatchObject({ code: 'no_access' });
    const appointed = await appointRepresentative(manager.ctx, { spaceId: board.id, personId: w.people.ana.personId, startsOn: day('2026-11-01'), sourceDocument: 'Appointment 12' });
    const notice = await savePost(rep.ctx, post);
    expect(notice.held).toBe(false);
    const proposed = await decideBoardRemoval(manager.ctx, { publicationId: notice.id, action: 'propose', reason: 'personal_data' });
    const reader = await w.user('bia', ['huvela.intranet.view', 'huvela.intranet.boards_manage']);
    expect((await publication(reader.ctx, { id: notice.id })).bodyHtml).toContain('Open meeting');
    await expect(decideBoardRemoval(manager.ctx, { publicationId: notice.id, action: 'approve' })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    await decideBoardRemoval(reader.ctx, { publicationId: notice.id, action: 'approve' }, { expectedVersion: proposed.version });
    await expect(publication(reader.ctx, { id: notice.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await feed(reader.ctx, { spaceId: board.id })).boardRemovals).toEqual([{ id: notice.id, reason: 'personal_data', version: 2 }]);
    const issuer = await saveIssuer(w.comms.ctx, { kind: 'legal_entity', referenceId: w.first, name: 'Taruvel' });
    await expect(saveAnnouncement(rep.ctx, { ...announcement(), issuerId: issuer.id, spaceId: board.id, readConfirmation: { required: true } })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: expect.stringContaining('not_on_board') });
    const saved = await saveAnnouncement(rep.ctx, { ...announcement(), issuerId: issuer.id, spaceId: board.id });
    await publish(rep.ctx, { id: saved.id, acknowledged: ['collision'] });
    expect(await openAnnouncement(reader.ctx, { id: saved.id })).toMatchObject({ recorded: false });
    await endAppointment(manager.ctx, { id: appointed.id, endsOn: day('2026-11-16') }, { expectedVersion: appointed.version });
    await expect(savePost(rep.ctx, post)).rejects.toMatchObject({ code: 'no_access' });
  });

  it('releases a tally only to voters and only after five ballots', async () => {
    const w = await world({ clock: manualClock(NOW) });
    const author = await w.user('ana');
    const confirm = async (user: typeof author) => confirmGuidelines(user.ctx, { version: (await guidelines(user.ctx, {})).version });
    await confirm(author);
    const { id } = await savePost(author.ctx, { bodyHtml: '<p>Pick a topic.</p>' });
    const draft = await savePoll(author.ctx, { publicationId: id, question: 'Which topic?', options: ['Gardening', 'Cooking'], multiple: false, closesAt: LATER });
    const vote = { publicationId: id, choices: [0], version: draft.version };
    const bia = await w.user('bia');
    await expect(castPollVote(bia.ctx, vote)).rejects.toMatchObject({ code: 'domain_rule_violated' });
    for (const voter of [author, bia, await w.user('caio'), w.comms, w.reviewer]) {
      if (voter !== author) await confirm(voter);
      await castPollVote(voter.ctx, vote);
      if (voter === author) expect((await poll(voter.ctx, { publicationId: id }))?.results).toBeNull();
    }
    expect((await poll(author.ctx, { publicationId: id }))?.results).toEqual({ voters: 5, counts: [5, 0] });
    await expect(savePoll(author.ctx, { publicationId: id, question: 'Changed?', options: ['A', 'B'], multiple: false, closesAt: LATER }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  });
});
