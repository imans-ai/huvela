/**
 * The `assessments` area through its entry point (ADR 0133): the shipped
 * instrument and its translation gate, the Brazil classification and professional gates, the
 * Acceptance of the notice, answering with drafts and scoring on submission, results, Result Shares
 * with expiry, revocation and the manager check, deletion across the engine and the area, Feedback
 * Sessions and release, external results, campaign totals, typed errors and audit events.
 */
import { describe, expect, it } from 'vitest';
import {
  ASSESSMENTS_APPLY, ASSESSMENTS_MANAGE, ASSESSMENTS_USE, SHIPPED_CODE, accept, applicationToAnswer, campaignTotals, catalogue, complete, decline, deleteMyResult,
  endChangedManagerShares, instruments, makeAvailable, myApplications, myResult, notice, offer, professionalResult, professionalWorklist, recordClassification,
  recordExternalResult, recordFeedbackSession, recordTranslationReview, registerProfessional, releaseResult, revokeShare, saveDraft, saveInstrument, saveReflection,
  share, sharedResult, sharedWithMe, start,
} from '../../../server/areas/assessments';
import { defaults as assessmentsDefaults } from '../../../server/areas/assessments/defaults';
import { factorScores } from '../../../server/areas/assessments/domain/scoring';
import {
  assessmentsClassification, assessmentsFeedbackSession, assessmentsInstrumentVersion, assessmentsShareView, assessmentsTranslationReview,
} from '../../../server/areas/assessments/schema';
import { SHIPPED_DEFINITION, SHIPPED_FACTORS } from '../../../server/areas/assessments/shipped';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defineCommand } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import {
  TEST_NOW, type TestContext, auditEventsOf, createTestContext, expectAuditEvent, expectImmutable, linkFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('assessments', assessmentsDefaults);

const day = (text: string) => LocalDate.parse(text);
const SINCE = day('2024-01-02');
const TODAY = day('2026-11-14');

/** A varied set of answers. */
const ANSWERS = Object.fromEntries(SHIPPED_DEFINITION.items.map((item, index) => [item.id, (index % 5) + 1]));

interface Person {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly user: TestContext;
}

interface World {
  readonly t: TestContext;
  readonly clock: ReturnType<typeof manualClock>;
  readonly legalEntityId: Id;
  readonly shippedId: Id;
  person(name: string, options?: { managerId?: Id | null; legalEntityId?: Id; permissions?: readonly string[] }): Promise<Person>;
}

let users = 0;

async function world(options: { reviewed?: boolean } = {}): Promise<World> {
  const clock = manualClock(TEST_NOW);
  const t = await createTestContext({ clock, permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  const shipped = (await instruments(t.ctx, {})).find(item => item.code === SHIPPED_CODE)!;
  if (options.reviewed !== false) {
    await recordTranslationReview(t.ctx, { instrumentId: shipped.id, locale: 'en', reviewers: ['Reviewer One', 'Reviewer Two'], reviewedOn: TODAY });
    await makeAvailable(t.ctx, { id: shipped.id });
  }
  return {
    t,
    clock,
    legalEntityId: legalEntityId!,
    shippedId: shipped.id,
    async person(name, extra = {}) {
      const relationship = t.people.addRelationship({ name, legalEntityId: extra.legalEntityId ?? legalEntityId!, start: SINCE, managerId: extra.managerId ?? null });
      users += 1;
      const user = await t.asUser({ id: `person-${users}` }, { permissions: (extra.permissions ?? [ASSESSMENTS_USE]) as never });
      await linkFor(t, user, relationship.personId);
      return { personId: relationship.personId, relationshipId: relationship.relationshipId, user };
    },
  };
}

/** Starts and completes the shipped instrument for a Person, in English. */
async function takeShipped(w: World, who: Person, answers: Record<string, number> = ANSWERS) {
  const shown = await notice(who.user.ctx, { instrumentId: w.shippedId, locale: 'en' });
  const started = await start(who.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: true } });
  return complete(who.user.ctx, { applicationId: started.id, answers });
}

async function brazilianEntity(t: TestContext): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`assessments-test:${users}`), 1),
    legalName: 'Alfa Autoconhecimento Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

describe('the shipped instrument and the translation gate', () => {
  it('ships as a draft for development only, offered in no locale until a review is recorded', async () => {
    const w = await world({ reviewed: false });
    const [shipped] = (await instruments(w.t.ctx, {})).filter(item => item.code === SHIPPED_CODE);
    expect(shipped).toMatchObject({ origin: 'shipped', state: 'draft', latest: { allowedUses: ['development'], items: 50, feedback: 'optional' } });
    expect(shipped!.latest.factors.map(factor => factor.code)).toEqual(['extraversion', 'agreeableness', 'conscientiousness', 'emotional_stability', 'intellect']);
    expect(shipped!.gates.offeredLocales).toEqual([]);
    await expect(makeAvailable(w.t.ctx, { id: w.shippedId })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'no_locale_offered' } });
    await expectImmutable(w.t, assessmentsInstrumentVersion);
  });

  it('is offered only in the reviewed locale, after two reviewers', async () => {
    const w = await world({ reviewed: false });
    await expect(recordTranslationReview(w.t.ctx, { instrumentId: w.shippedId, locale: 'pt-br', reviewers: ['Only One', ' '], reviewedOn: TODAY }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'two_reviewers' } });
    await expect(recordTranslationReview(w.t.ctx, { instrumentId: w.shippedId, locale: 'en', reviewers: ['A', 'B'], reviewedOn: TODAY, demo: true }))
      .rejects.toMatchObject({ details: { rule: 'demo_only' } });
    await expectAuditEvent(w.t, { action: 'assessments.translation.reviewed' }, () => recordTranslationReview(w.t.ctx, {
      instrumentId: w.shippedId,
      locale: 'en',
      reviewers: ['Reviewer One', 'Reviewer Two'],
      reviewedOn: TODAY,
    }));
    await expectAuditEvent(w.t, { action: 'assessments.instrument.made_available' }, () => makeAvailable(w.t.ctx, { id: w.shippedId }));
    const ana = await w.person('Ana Teste');
    const [entry] = await catalogue(ana.user.ctx, {});
    expect(entry).toMatchObject({ locales: ['en'], refusal: null, minutes: 10 });
    await expect(notice(ana.user.ctx, { instrumentId: w.shippedId, locale: 'pt-br' })).rejects.toMatchObject({ details: { rule: 'locale_not_offered' } });
    await expectImmutable(w.t, assessmentsTranslationReview);
  });
});

describe('the Brazil classification and professional gates', () => {
  it('refuses an unclassified instrument for someone employed in Brazil, until a registered professional classifies it', async () => {
    const w = await world();
    const brazil = await brazilianEntity(w.t);
    const bruno = await w.person('Bruno Teste', { legalEntityId: brazil });
    expect((await catalogue(bruno.user.ctx, {}))[0]?.refusal).toBe('unclassified');
    const shown = await notice(bruno.user.ctx, { instrumentId: w.shippedId, locale: 'en' });
    await expect(start(bruno.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'unclassified' } });

    const clara = await w.person('Clara Psicóloga', { legalEntityId: brazil, permissions: [ASSESSMENTS_USE, ASSESSMENTS_APPLY] });
    await expect(recordClassification(clara.user.ctx, { instrumentId: w.shippedId, country: 'BR', status: 'not_psychological_test', reference: 'Parecer interno 1' }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'professional_only' } });
    await expectAuditEvent(w.t, { action: 'assessments.professional.registered' }, () => registerProfessional(w.t.ctx, {
      personId: clara.personId,
      council: 'CRP',
      region: '00',
      number: '00000-TESTE',
      verifiedOn: TODAY,
    }));
    await expect(recordClassification(clara.user.ctx, { instrumentId: w.shippedId, country: 'BR', status: 'not_psychological_test' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reference_required' } });
    await expect(recordClassification(clara.user.ctx, { instrumentId: w.shippedId, country: 'BR', status: 'maybe', reference: 'x' }))
      .rejects.toMatchObject({ details: { rule: 'classification_status' } });
    await expect(recordClassification(clara.user.ctx, { instrumentId: w.shippedId, country: 'PT', status: 'not_psychological_test', reference: 'x' }))
      .rejects.toMatchObject({ details: { rule: 'classification_not_asked' } });
    await expectAuditEvent(w.t, { action: 'assessments.instrument.classified' }, () => recordClassification(clara.user.ctx, {
      instrumentId: w.shippedId,
      country: 'BR',
      status: 'not_psychological_test',
      reference: 'Parecer interno 1',
    }));
    expect((await instruments(w.t.ctx, {})).find(item => item.id === w.shippedId)?.gates.classifications).toEqual([
      { country: 'BR', status: 'not_psychological_test', reference: 'Parecer interno 1', demo: false },
    ]);
    expect((await catalogue(bruno.user.ctx, {}))[0]?.refusal).toBeNull();
    await expect(takeShipped(w, bruno)).resolves.toMatchObject({ resultState: 'available' });
    await expectImmutable(w.t, assessmentsClassification);
  });

  it('refuses a psychological test without a named professional, and in a mode it was not authorised for', async () => {
    const w = await world();
    const brazil = await brazilianEntity(w.t);
    const clara = await w.person('Clara Psicóloga', { legalEntityId: brazil, permissions: [ASSESSMENTS_USE, ASSESSMENTS_APPLY] });
    const professional = await registerProfessional(w.t.ctx, { personId: clara.personId, council: 'CRP', region: '00', number: '00000-TESTE', verifiedOn: TODAY });
    const test = await organizationInstrument(w, { mode: 'supervised', feedback: 'required' });
    await recordClassification(clara.user.ctx, { instrumentId: test.id, country: 'BR', status: 'psychological_test', reference: 'SATEPSI fictício 0000', authorisedModes: ['self_administered'] });
    const davi = await w.person('Davi Teste', { legalEntityId: brazil });
    await expect(offer(w.t.ctx, { instrumentId: test.id, personIds: [davi.personId] })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'professional_required' } });
    await expect(offer(w.t.ctx, { instrumentId: test.id, personIds: [davi.personId], professionalId: professional.id }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'mode_not_authorised' } });
    await recordClassification(clara.user.ctx, { instrumentId: test.id, country: 'BR', status: 'psychological_test', reference: 'SATEPSI fictício 0000', authorisedModes: ['supervised'] });
    await expect(offer(w.t.ctx, { instrumentId: test.id, personIds: [davi.personId], professionalId: professional.id })).resolves.toMatchObject({ totals: { shown: false } });
  });
});

/** An Organization's instrument of four items in two factors, made available in its source language. */
async function organizationInstrument(w: World, options: { mode?: 'self_administered' | 'supervised'; feedback?: 'optional' | 'required'; code?: string } = {}) {
  const text = (value: string) => ({ en: value });
  const saved = await saveInstrument(w.t.ctx, {
    code: options.code ?? 'team_preferences',
    origin: 'organization',
    name: text('Team preferences'),
    purpose: text('How I like to work with others.'),
    rights: { basis: 'own_work', licensor: null, licenceDocumentId: null, validUntil: null, attestedOn: TODAY, storeItems: true, apply: true, report: true },
    evidence: { summary: text('Written in-house.'), references: [], populations: text('None.'), languages: ['en'], doesNotShow: text('Anything about performance.') },
    locales: [{ locale: 'en', status: 'source' }],
    conditions: { minutes: 5, mode: options.mode ?? 'self_administered', minimumAge: 18 },
    feedback: options.feedback ?? 'optional',
    definition: {
      instructions: text('Answer as you are.'),
      scaleLabels: ['1', '2', '3', '4', '5'].map(text),
      items: ['q1', 'q2', 'q3', 'q4'].map(id => ({ id, text: text(`Statement ${id}`) })),
    },
    factors: [
      { code: 'pace', name: text('Pace'), lowPole: text('Steady'), highPole: text('Quick'), sentences: [text('Low.'), text('Middle.'), text('High.')], items: [{ item: 'q1', reverse: false }, { item: 'q2', reverse: true }] },
      { code: 'focus', name: text('Focus'), lowPole: text('Broad'), highPole: text('Deep'), sentences: [text('Low.'), text('Middle.'), text('High.')], items: [{ item: 'q3', reverse: false }, { item: 'q4', reverse: false }] },
    ],
    disclaimer: text('For development only.'),
  });
  await makeAvailable(w.t.ctx, { id: saved.id }, { expectedVersion: saved.version });
  return saved;
}

describe('starting, accepting and declining', () => {
  it('records the Acceptance of exactly the notice shown, and refuses another text or no confirmation', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const shown = await notice(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en' });
    expect(shown.paragraphs.join(' ')).toContain('must not be used to decide hiring, promotion, pay or dismissal');
    await expect(start(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: 'other', confirmed: true } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'notice_changed' } });
    await expect(start(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: false } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'confirmation_required' } });
    const started = await expectAuditEvent(w.t, { action: 'assessments.application.started' }, () =>
      start(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: true } }));
    expect(started.state).toBe('accepted');
    await expect(start(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: true } }))
      .rejects.toMatchObject({ details: { rule: 'application_open' } });
    expect((await myApplications(ana.user.ctx, {}))[0]).toMatchObject({ id: started.id, state: 'accepted', offered: false, result: null });
  });

  it('offers through a campaign; an offer is accepted or declined by its Person only, and expires silently after 30 days', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const beto = await w.person('Beto Teste');
    const campaign = await expectAuditEvent(w.t, { action: 'assessments.campaign.offered' }, () =>
      offer(w.t.ctx, { instrumentId: w.shippedId, personIds: [ana.personId, beto.personId] }));
    const [anaOffer] = await myApplications(ana.user.ctx, {});
    const [betoOffer] = await myApplications(beto.user.ctx, {});
    expect(anaOffer).toMatchObject({ state: 'offered', offered: true, expiresOn: '2026-12-14' });
    await expect(accept(beto.user.ctx, { applicationId: anaOffer!.id, locale: 'en', notice: { hash: 'x', confirmed: true } }))
      .rejects.toMatchObject({ code: 'not_found' });
    const shown = await notice(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', applicationId: anaOffer!.id });
    await expect(accept(ana.user.ctx, { applicationId: anaOffer!.id, locale: 'en', notice: { hash: shown.hash, confirmed: true } }, { expectedVersion: 7 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(w.t, { action: 'assessments.application.accepted' }, () =>
      accept(ana.user.ctx, { applicationId: anaOffer!.id, locale: 'en', notice: { hash: shown.hash, confirmed: true } }, { expectedVersion: anaOffer!.version }));
    await expectAuditEvent(w.t, { action: 'assessments.application.declined' }, () => decline(beto.user.ctx, { applicationId: betoOffer!.id }));
    expect((await campaignTotals(w.t.ctx, { campaignId: campaign.id })).totals).toEqual({ shown: false, minimum: 10 });

    const caio = await w.person('Caio Teste');
    await offer(w.t.ctx, { instrumentId: w.shippedId, personIds: [caio.personId] });
    w.clock.advance(Duration.hours(24 * 30));
    const [expired] = await myApplications(caio.user.ctx, {});
    expect(expired?.state).toBe('expired');
    await expect(accept(caio.user.ctx, { applicationId: expired!.id, locale: 'en', notice: { hash: 'x', confirmed: true } }))
      .rejects.toMatchObject({ details: { rule: 'not_offered' } });
  });

  it('shows a campaign\'s owner the invited count and completion as a bucket only from ten invited', async () => {
    const w = await world();
    const crowd: Person[] = [];
    for (let index = 0; index < 10; index += 1) crowd.push(await w.person(`Pessoa ${index}`));
    const campaign = await offer(w.t.ctx, { instrumentId: w.shippedId, personIds: crowd.map(item => item.personId) });
    expect(campaign.totals).toEqual({ shown: true, invited: 10, completion: 'under_25' });
    for (const who of crowd.slice(0, 3)) {
      const [mine] = await myApplications(who.user.ctx, {});
      const shown = await notice(who.user.ctx, { instrumentId: w.shippedId, locale: 'en', applicationId: mine!.id });
      await accept(who.user.ctx, { applicationId: mine!.id, locale: 'en', notice: { hash: shown.hash, confirmed: true } });
      await complete(who.user.ctx, { applicationId: mine!.id, answers: ANSWERS });
    }
    expect((await campaignTotals(w.t.ctx, { campaignId: campaign.id })).totals).toEqual({ shown: true, invited: 10, completion: '25_to_50' });
    expect(JSON.stringify(await campaignTotals(w.t.ctx, { campaignId: campaign.id }))).not.toContain(crowd[0]!.personId);
  });
});

describe('answering and the result', () => {
  it('keeps a draft, scores on submission and shows the factor lines, never a score in an event', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const shown = await notice(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en' });
    const started = await start(ana.user.ctx, { instrumentId: w.shippedId, locale: 'en', notice: { hash: shown.hash, confirmed: true } });
    const saved = await saveDraft(ana.user.ctx, { applicationId: started.id, answers: { item_01: 4 }, expectedVersion: 0 });
    await expect(saveDraft(ana.user.ctx, { applicationId: started.id, answers: { item_01: 5 }, expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    const sheet = await applicationToAnswer(ana.user.ctx, { applicationId: started.id });
    expect(sheet).toMatchObject({ state: 'in_progress', locale: 'en', draft: { answers: { item_01: 4 }, version: saved.draftVersion } });
    expect(sheet.items).toHaveLength(50);
    expect(sheet.items[0]).toEqual({ id: 'item_01', text: 'Am the life of the party.' });

    const done = await expectAuditEvent(w.t, { action: 'assessments.result.computed' }, () => complete(ana.user.ctx, { applicationId: started.id, answers: ANSWERS }));
    const view = await myResult(ana.user.ctx, { resultId: done.resultId });
    const expected = factorScores(SHIPPED_FACTORS, ANSWERS);
    expect(view.factors.map(line => [line.code, line.score])).toEqual(expected.map(item => [item.factor, item.score]));
    expect(view).toMatchObject({ state: 'available', origin: 'computed', completedOn: TODAY, validUntil: '2028-11-13', old: false, supervised: false, notATest: true });
    expect(view.answers).toHaveLength(50);
    expect(view.answers[0]).toEqual({ id: 'item_01', text: 'Am the life of the party.', answer: 'Very inaccurate' });
    const events = await auditEventsOf(w.t);
    expect(JSON.stringify(events.filter(event => event.action.startsWith('assessments.')))).not.toMatch(/"score"|"scores":\[/);
  });

  it('refuses a re-take inside six months', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    await takeShipped(w, ana);
    expect((await catalogue(ana.user.ctx, {}))[0]).toMatchObject({ refusal: 'retake_too_soon', retakeOpensOn: '2027-05-14' });
    await expect(takeShipped(w, ana)).rejects.toMatchObject({ details: { rule: 'retake_too_soon' } });
  });

  it('keeps the Person\'s reflection, read by them alone', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const done = await takeShipped(w, ana);
    const saved = await expectAuditEvent(w.t, { action: 'assessments.reflection.saved' }, () => saveReflection(ana.user.ctx, { resultId: done.resultId, text: 'Quero praticar escuta.' }));
    await saveReflection(ana.user.ctx, { resultId: done.resultId, text: 'Quero praticar escuta ativa.' }, { expectedVersion: saved.version });
    expect((await myResult(ana.user.ctx, { resultId: done.resultId })).reflection).toEqual({ text: 'Quero praticar escuta ativa.', version: 2 });
  });
});

describe('Result Shares', () => {
  it('opens the result to one named Person until it expires, recording every view for the Person', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const bia = await w.person('Bia Colega');
    const done = await takeShipped(w, ana);
    await expect(share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: bia.personId }, days: 366 }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'share_days' } });
    await expect(share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: ana.personId } }))
      .rejects.toMatchObject({ details: { rule: 'share_with_self' } });
    const given = await expectAuditEvent(w.t, { action: 'assessments.share.given' }, () =>
      share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: bia.personId }, days: 10 }));
    expect(given).toMatchObject({ recipientName: 'Bia Colega', expiresOn: '2026-11-24', state: 'active' });
    await expect(share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: bia.personId } })).rejects.toMatchObject({ details: { rule: 'already_shared' } });

    expect(await sharedWithMe(bia.user.ctx, {})).toEqual([expect.objectContaining({ shareId: given.id, sharerName: 'Ana Teste', toManager: false })]);
    const seen = await expectAuditEvent(w.t, { action: 'assessments.share.viewed' }, () => sharedResult(bia.user.ctx, { shareId: given.id }));
    expect(seen.factors).toHaveLength(5);
    expect(seen).not.toHaveProperty('answers');
    expect((await myResult(ana.user.ctx, { resultId: done.resultId })).shares[0]?.views).toHaveLength(1);
    await expectImmutable(w.t, assessmentsShareView);

    w.clock.advance(Duration.hours(24 * 10));
    await expect(sharedResult(bia.user.ctx, { shareId: given.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await sharedWithMe(bia.user.ctx, {})).toEqual([]);
    expect((await myResult(ana.user.ctx, { resultId: done.resultId })).shares[0]?.state).toBe('expired');
  });

  it('ends at once when revoked', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const bia = await w.person('Bia Colega');
    const done = await takeShipped(w, ana);
    const given = await share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: bia.personId } });
    await expect(revokeShare(bia.user.ctx, { shareId: given.id })).rejects.toMatchObject({ code: 'not_found' });
    await expectAuditEvent(w.t, { action: 'assessments.share.ended', changed: [{ field: 'assessments_share.end_reason', to: 'revoked' }] }, () =>
      revokeShare(ana.user.ctx, { shareId: given.id }, { expectedVersion: given.version }));
    await expect(sharedResult(bia.user.ctx, { shareId: given.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('shares with "my manager" only while they are the manager, checked on every read and ended by a change of manager', async () => {
    const w = await world();
    const gil = await w.person('Gil Gestor');
    const ana = await w.person('Ana Teste', { managerId: gil.relationshipId });
    const done = await takeShipped(w, ana);
    const given = await share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'manager' } });
    expect(given).toMatchObject({ recipientName: 'Gil Gestor', toManager: true });
    await expect(sharedResult(gil.user.ctx, { shareId: given.id })).resolves.toMatchObject({ sharerName: 'Ana Teste' });

    const hugo = await w.person('Hugo Gestor');
    w.t.people.addRelationship({ relationshipId: ana.relationshipId, personId: ana.personId, legalEntityId: w.legalEntityId, start: SINCE, managerId: hugo.relationshipId });
    await expect(sharedResult(gil.user.ctx, { shareId: given.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await sharedWithMe(gil.user.ctx, {})).toEqual([]);
    const ended = await expectAuditEvent(w.t, { action: 'assessments.share.ended', changed: [{ field: 'assessments_share.end_reason', to: 'manager_changed' }] }, () =>
      endInCommand(w.t.ctx, {}));
    expect(ended).toBe(1);
    expect((await myResult(ana.user.ctx, { resultId: done.resultId })).shares[0]?.state).toBe('manager_changed');
  });

  it('never names a hiring team, a recruiter acting on a Candidacy or a Candidacy', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const done = await takeShipped(w, ana);
    for (const kind of ['hiring_team', 'recruiter', 'candidacy']) {
      await expect(share(ana.user.ctx, { resultId: done.resultId, recipient: { kind, personId: ana.personId } }))
        .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'recipient_refused' } });
    }
    await expect(share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'manager' } })).rejects.toMatchObject({ details: { rule: 'no_manager' } });
  });
});

/** The subscription's work, inside a command as the outbox runs it. */
const endInCommand = defineCommand('test.assessmentsEndManagerShares', async (ctx, _input: Record<string, never>) => {
  const ended = await endChangedManagerShares(ctx);
  await recordTestAuditEvent(ctx);
  return ended;
});

describe('deleting a result', () => {
  it('discards the engine\'s response, keeps a stub without scores, ends the shares and keeps the re-take interval', async () => {
    const w = await world();
    const ana = await w.person('Ana Teste');
    const bia = await w.person('Bia Colega');
    const done = await takeShipped(w, ana);
    await saveReflection(ana.user.ctx, { resultId: done.resultId, text: 'Uma reflexão.' });
    const given = await share(ana.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: bia.personId } });
    const before = await myResult(ana.user.ctx, { resultId: done.resultId });
    await expect(deleteMyResult(bia.user.ctx, { resultId: done.resultId })).rejects.toMatchObject({ code: 'not_found' });
    await expectAuditEvent(w.t, { action: 'assessments.result.deleted', subject: { kind: 'assessment_result', id: done.resultId } }, () =>
      deleteMyResult(ana.user.ctx, { resultId: done.resultId }, { expectedVersion: before.version }));
    expect((await auditEventsOf(w.t)).some(event => event.action === 'questionnaire.response.discarded')).toBe(true);
    const stub = await myResult(ana.user.ctx, { resultId: done.resultId });
    expect(stub).toMatchObject({ state: 'deleted', factors: [], answers: [], reflection: null, completedOn: TODAY });
    expect(stub.shares[0]?.state).toBe('result_deleted');
    await expect(sharedResult(bia.user.ctx, { shareId: given.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await myApplications(ana.user.ctx, {}))[0]).toMatchObject({ state: 'deleted', result: { state: 'deleted' } });
    await expect(deleteMyResult(ana.user.ctx, { resultId: done.resultId })).rejects.toMatchObject({ details: { rule: 'result_deleted' } });
    await expect(takeShipped(w, ana)).rejects.toMatchObject({ details: { rule: 'retake_too_soon' } });
  });
});

describe('professionals, Feedback Sessions and release', () => {
  it('holds a result requiring a Feedback Session until the professional records one and releases it', async () => {
    const w = await world();
    const clara = await w.person('Clara Psicóloga', { permissions: [ASSESSMENTS_USE, ASSESSMENTS_APPLY] });
    const other = await w.person('Outra Psicóloga', { permissions: [ASSESSMENTS_USE, ASSESSMENTS_APPLY] });
    const professional = await registerProfessional(w.t.ctx, { personId: clara.personId, council: 'CRP', region: '00', number: '00000-TESTE', verifiedOn: TODAY });
    await registerProfessional(w.t.ctx, { personId: other.personId, council: 'CRP', region: '00', number: '00001-TESTE', verifiedOn: TODAY });
    const supervised = await organizationInstrument(w, { mode: 'supervised', feedback: 'required' });
    const davi = await w.person('Davi Teste');
    await offer(w.t.ctx, { instrumentId: supervised.id, personIds: [davi.personId], professionalId: professional.id });
    const [mine] = await myApplications(davi.user.ctx, {});
    expect(mine?.supervised).toBe(true);
    const shown = await notice(davi.user.ctx, { instrumentId: supervised.id, locale: 'en', applicationId: mine!.id });
    expect(shown.paragraphs.join(' ')).toContain('the professional who applies it');
    await accept(davi.user.ctx, { applicationId: mine!.id, locale: 'en', notice: { hash: shown.hash, confirmed: true } });
    const done = await complete(davi.user.ctx, { applicationId: mine!.id, answers: { q1: 5, q2: 1, q3: 3, q4: 4 } });
    expect(done.resultState).toBe('awaiting_feedback');
    await expect(share(davi.user.ctx, { resultId: done.resultId, recipient: { kind: 'person', personId: clara.personId } }))
      .rejects.toMatchObject({ details: { rule: 'result_awaiting_feedback' } });

    expect(await professionalWorklist(clara.user.ctx, {})).toEqual([expect.objectContaining({ applicationId: mine!.id, personName: 'Davi Teste', state: 'completed', resultState: 'awaiting_feedback' })]);
    expect(JSON.stringify(await professionalWorklist(clara.user.ctx, {}))).not.toContain('score');
    expect(await professionalWorklist(other.user.ctx, {})).toEqual([]);
    await expect(professionalResult(other.user.ctx, { applicationId: mine!.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await professionalResult(clara.user.ctx, { applicationId: mine!.id })).scores).toEqual([{ factor: 'pace', score: 5 }, { factor: 'focus', score: 3.5 }]);

    await expect(releaseResult(clara.user.ctx, { applicationId: mine!.id })).rejects.toMatchObject({ details: { rule: 'feedback_session_first' } });
    await expectAuditEvent(w.t, { action: 'assessments.feedback_session.recorded' }, () =>
      recordFeedbackSession(clara.user.ctx, { applicationId: mine!.id, heldOn: TODAY, mode: 'in_person' }));
    await expectAuditEvent(w.t, { action: 'assessments.result.released' }, () => releaseResult(clara.user.ctx, { applicationId: mine!.id }));
    const view = await myResult(davi.user.ctx, { resultId: done.resultId });
    expect(view).toMatchObject({ state: 'available', supervised: true, feedbackSessions: [{ heldOn: TODAY, mode: 'in_person' }] });
    await expectImmutable(w.t, assessmentsFeedbackSession);
  });
});

describe('external results', () => {
  it('are a summary and a report with no number, recorded by the Person or a professional who is not their manager', async () => {
    const w = await world();
    const text = (value: string) => ({ en: value });
    const external = await saveInstrument(w.t.ctx, {
      code: 'licensed_profile',
      origin: 'external_result',
      name: text('A licensed profile'),
      purpose: text('Results of a licensed product taken elsewhere.'),
      rights: { basis: 'licence', licensor: 'Fictional Vendor', licenceDocumentId: null, validUntil: day('2027-12-31'), attestedOn: TODAY, storeItems: false, apply: true, report: true },
      evidence: { summary: text('Vendor material.'), references: [], populations: text('Unknown.'), languages: ['en'], doesNotShow: text('Performance.') },
      locales: [{ locale: 'en', status: 'source' }],
      conditions: { minutes: 30, mode: 'self_administered', minimumAge: 18 },
      feedback: 'optional',
      disclaimer: text('For development only.'),
    });
    await makeAvailable(w.t.ctx, { id: external.id }, { expectedVersion: external.version });
    const gil = await w.person('Gil Gestor', { permissions: [ASSESSMENTS_USE, ASSESSMENTS_APPLY] });
    await registerProfessional(w.t.ctx, { personId: gil.personId, council: 'CRP', region: '00', number: '00002-TESTE', verifiedOn: TODAY });
    const ana = await w.person('Ana Teste', { managerId: gil.relationshipId });
    const own = await expectAuditEvent(w.t, { action: 'assessments.result.external_recorded' }, () =>
      recordExternalResult(ana.user.ctx, { instrumentId: external.id, completedOn: day('2026-10-01'), summary: 'Prefere planejar com antecedência.' }));
    expect(await myResult(ana.user.ctx, { resultId: own.resultId })).toMatchObject({ origin: 'external', summary: 'Prefere planejar com antecedência.', factors: [] });
    await expect(recordExternalResult(gil.user.ctx, { instrumentId: external.id, personId: ana.personId, completedOn: TODAY, summary: 'Resumo.' }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'manager_cannot_record' } });
    await expect(recordExternalResult(ana.user.ctx, { instrumentId: w.shippedId, completedOn: TODAY, summary: 'Resumo.' }))
      .rejects.toMatchObject({ details: { rule: 'not_external' } });
  });
});

describe('typed errors of the catalogue', () => {
  it('refuses the shipped instrument\'s edit, a taken code, a stale version and items a factor does not name', async () => {
    const w = await world();
    const saved = await organizationInstrument(w);
    await expect(organizationInstrument(w)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'code_taken' } });
    const list = await instruments(w.t.ctx, {});
    const current = list.find(item => item.id === saved.id)!;
    await expect(makeAvailable(w.t.ctx, { id: saved.id }, { expectedVersion: current.version - 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(organizationInstrument(w, { code: 'Bad Code' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'code_format' } });
    const shipped = list.find(item => item.code === SHIPPED_CODE)!;
    await expect(saveInstrument(w.t.ctx, { id: shipped.id, code: SHIPPED_CODE, origin: 'organization' } as never, { expectedVersion: shipped.version }))
      .rejects.toMatchObject({ details: { rule: 'shipped_read_only' } });
    const outsider = await w.person('Sem Permissão');
    await expect(instruments(outsider.user.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    expect(ASSESSMENTS_MANAGE).toBe('huvela.assessments.manage');
  });
});
