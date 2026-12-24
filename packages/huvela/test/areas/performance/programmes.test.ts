/**
 * Review Programmes and anchored enrolment through the `performance` entry point: saving and moving
 * a programme with its typed errors and audit events; enrolment on the anchor into the anchor
 * month's cycle, created on demand, pending until its day and then open with its own stage dates
 * and the template version pinned at enrolment; a trial extension that moves a pending review and
 * flags a started one; the Brazil pack's early-tenure preset, off by default and manager-only.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { onTrialReviewDue, recommendTrialOutcome, trialReviews } from '../../../server/areas/journeys';
import { serveTrialTerms } from '../../../server/areas/journeys/ports';
import { movementApplied } from '../../../server/areas/people';
import {
  type ProgrammeView, type StageOffsets, type TemplateDefinition, cycleReviews, cycles, myWork, programmeOptions, programmes, publishTemplate, saveProgramme,
  saveTemplateDraft, setProgrammeState, template,
  contestResult, form, releaseReview, review, submitConclusion, submitForm,
} from '../../../server/areas/performance';
import { type ProgrammeTrialTerm, serveProgrammeTrialTerms } from '../../../server/areas/performance/ports';
import { performanceReview } from '../../../server/areas/performance/cycles/schema';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { defineCommand } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox, publish } from '../../../server/kernel/outbox';
import { runDue } from '../../../server/kernel/scheduler';
import { createLegalEntity } from '../../../server/kernel/structure';
import type { LocalDate } from '../../../server/kernel/time';
import { Instant, TimeZone } from '../../../server/kernel/time';
import { auditEventsOf, expectAuditEvent, grantFor, recordTestAuditEvent, testSubjectKind } from '../../support';
import { TODAY, type World, answersFor, days, definition180, en, formOf, world } from './world';

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/** Opens 30 days before the anchor, answers due 10 days before, released by 10 days after. */
const OFFSETS: StageOffsets = { opens: -30, answeringDue: -10, answeringCutoff: -5, conclusionDue: 0, releaseFrom: -10, releaseUntil: 10 };
/** The Brazil pack's early-tenure offsets. */
const EARLY: StageOffsets = { opens: -24, answeringDue: -12, answeringCutoff: -10, conclusionDue: -10, releaseFrom: -12, releaseUntil: -10 };

/** A manager-only template (the early-tenure shape). */
function managerOnly(w: World): TemplateDefinition {
  const full = definition180(w.scaleId);
  return {
    ...full,
    relations: ['manager'],
    sections: full.sections.map(entry => (entry.instrument === 'overall' ? entry : { ...entry, answeredBy: { manager: 1 } }) as TemplateDefinition['sections'][number]),
  };
}

/** The trial terms the contract terms would carry, as a fake of the people area's answer. */
function fakeTrialTerms(): Map<Id, ProgrammeTrialTerm> {
  const terms = new Map<Id, ProgrammeTrialTerm>();
  perTest.push(serveProgrammeTrialTerms({ async trialOn(_ctx, input) {
    return terms.get(input.relationshipId) ?? null;
  } }));
  return terms;
}

const at = (w: World, date: LocalDate) => w.clock.set(Instant.parse(`${date}T12:00:00.000Z`));

/** A published template: its id and the version in force. */
async function published(w: World, code: string, definition: TemplateDefinition = definition180(w.scaleId)): Promise<{ templateId: Id; versionId: Id }> {
  const draft = await saveTemplateDraft(w.t.ctx, { code, name: en(`Template ${code}`), definition });
  const view = await publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
  return { templateId: view.id, versionId: view.current!.id };
}

async function activated(w: World, view: ProgrammeView): Promise<ProgrammeView> {
  return setProgrammeState(w.t.ctx, { programmeId: view.id, state: 'active' }, { expectedVersion: view.version });
}

async function reviewsOf(w: World, relationshipId: Id) {
  return w.t.db.select().from(performanceReview)
    .where(and(eq(performanceReview.organizationId, w.t.organization.id), eq(performanceReview.relationshipId, relationshipId)));
}

/** A Movement announced as the people area would, for the fake relationships of the harness. */
const announce = defineCommand('test.performanceAnnounce', async (ctx, input: { data: z.infer<typeof movementApplied.data> }) => {
  await publish(ctx, movementApplied, { subject: { kind: testSubjectKind, id: input.data.relationshipId }, legalEntityId: input.data.legalEntityId, data: input.data });
  await recordTestAuditEvent(ctx);
});

describe('saving and moving a programme', () => {
  it('creates a draft, refuses what is wrong with typed errors, and moves only along its states', async () => {
    const w = await world();
    const { templateId } = await published(w, 'programme');
    const base = { name: 'Review at four months', templateId, anchor: { kind: 'admission', parameters: { days: 120 } }, offsets: OFFSETS };
    await expect(saveProgramme(w.t.ctx, { ...base, anchor: { kind: 'birthday' } })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'anchor_unknown' } });
    await expect(saveProgramme(w.t.ctx, { ...base, anchor: { kind: 'admission', parameters: { weeks: 3 } } })).rejects.toMatchObject({ details: { rule: 'anchor_parameters_invalid' } });
    await expect(saveProgramme(w.t.ctx, { ...base, offsets: { ...OFFSETS, answeringCutoff: -20 } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'cutoff_before_due', issues: [{ path: ['offsets', 'answeringCutoff'] }] } });
    await expect(saveProgramme(w.t.ctx, { ...base, name: ' ' })).rejects.toMatchObject({ details: { rule: 'name_required' } });
    await expect(saveProgramme(w.t.ctx, { ...base, rule: { include: [w.ana.relationshipId], exclude: [w.ana.relationshipId] } })).rejects.toMatchObject({ details: { rule: 'included_and_excluded' } });
    await expect(saveProgramme(w.t.ctx, { ...base, preset: 'early_tenure' })).rejects.toMatchObject({ details: { rule: 'preset_unknown' } });

    const created = await expectAuditEvent(w.t, { action: 'performance.programme.created' }, () => saveProgramme(w.t.ctx, base));
    expect(created).toMatchObject({ state: 'draft', anchor: { kind: 'admission', parameters: { days: 120 } }, offsets: OFFSETS, preset: null, reviews: { pending: 0, running: 0, ended: 0 } });
    await expect(setProgrammeState(w.t.ctx, { programmeId: created.id, state: 'paused' }, { expectedVersion: created.version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'programme_state_invalid' } });
    const renamed = await expectAuditEvent(w.t, { action: 'performance.programme.saved' }, () => saveProgramme(w.t.ctx, { ...base, programmeId: created.id, name: 'Review at 120 days' }, { expectedVersion: created.version }));
    await expect(saveProgramme(w.t.ctx, { ...base, programmeId: created.id }, { expectedVersion: created.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const active = await expectAuditEvent(w.t, { action: 'performance.programme.state_changed' }, () => activated(w, renamed));
    const paused = await setProgrammeState(w.t.ctx, { programmeId: active.id, state: 'paused' }, { expectedVersion: active.version });
    const resumed = await setProgrammeState(w.t.ctx, { programmeId: paused.id, state: 'active' }, { expectedVersion: paused.version });
    const retired = await setProgrammeState(w.t.ctx, { programmeId: resumed.id, state: 'retired' }, { expectedVersion: resumed.version });
    expect(retired.state).toBe('retired');
    await expect(saveProgramme(w.t.ctx, { ...base, programmeId: created.id }, { expectedVersion: retired.version })).rejects.toMatchObject({ details: { rule: 'programme_retired' } });
    expect((await programmes(w.t.ctx, {})).map(entry => entry.name)).toEqual(['Review at 120 days']);
  });

  it('refuses to activate a programme whose template has no published version', async () => {
    const w = await world();
    const draft = await saveTemplateDraft(w.t.ctx, { code: 'unpublished', name: en('Unpublished'), definition: definition180(w.scaleId) });
    const created = await saveProgramme(w.t.ctx, { name: 'Too early', templateId: draft.id, anchor: { kind: 'anniversary' }, offsets: OFFSETS });
    await expect(activated(w, created)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'template_not_published' } });
  });
});

describe('enrolment on the anchor', () => {
  it('enrols each matching relationship into its anchor month\'s cycle, pending until its day, with its own dates', async () => {
    const w = await world();
    const { templateId, versionId } = await published(w, 'programme-180');
    // Anchored 120 days after admission: one opened already, one later, the long-standing staff closed.
    const soon = w.t.people.addRelationship({ name: 'Sara Recente', legalEntityId: w.legalEntityId, start: days(-100), managerId: w.manager.relationshipId });
    const later = w.t.people.addRelationship({ name: 'Leo Novo', legalEntityId: w.legalEntityId, start: days(-30), managerId: w.manager.relationshipId });
    const created = await saveProgramme(w.t.ctx, {
      name: 'Review at 120 days',
      templateId,
      anchor: { kind: 'admission', parameters: { days: 120 } },
      offsets: OFFSETS,
      rule: { predicates: [{ kind: 'legal_entity', values: [w.legalEntityId] }], exclude: [w.hr.relationshipId] },
    });
    const active = await expectAuditEvent(w.t, { action: 'performance.review.enrolled' }, () => activated(w, created));
    expect(active.reviews).toEqual({ pending: 1, running: 1, ended: 0 });

    const programmeCycles = (await cycles(w.t.ctx, {})).filter(entry => entry.origin === 'programme');
    expect(programmeCycles.map(entry => entry.programme?.anchorMonth).sort()).toEqual([days(20).slice(0, 7), days(90).slice(0, 7)].sort());
    expect(programmeCycles.every(entry => entry.state === 'running' && entry.template.versionId === versionId)).toBe(true);
    const soonCycle = programmeCycles.find(entry => entry.programme?.anchorMonth === days(20).slice(0, 7))!;
    const [opened] = await cycleReviews(w.t.ctx, { cycleId: soonCycle.id });
    expect(opened).toMatchObject({ relationshipId: soon.relationshipId, state: 'collecting', managerState: 'invited', anchor: { date: days(20), opensOn: days(-10) } });
    const actions = (await auditEventsOf(w.t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['performance.cycle.created', 'performance.review.enrolled', 'performance.review.opened']));

    // The manager's form is due on the review's own date, not the cycle's.
    const work = await myWork(w.manager.user!.ctx, {});
    expect(work.find(item => item.reviewId === opened!.id)).toMatchObject({ kind: 'form', due: days(10) });

    // A new template version does not reach a review already enrolled.
    const current = await template(w.t.ctx, { templateId });
    const changed = await saveTemplateDraft(w.t.ctx, { templateId, code: current.code, name: en('Programme review, second version'), definition: current.draft.definition }, { expectedVersion: current.version });
    await publishTemplate(w.t.ctx, { templateId }, { expectedVersion: changed.version });
    const [pending] = await reviewsOf(w, later.relationshipId);
    expect(pending).toMatchObject({ state: 'pending', templateVersionId: versionId, anchorDate: days(90), opensOn: days(60), anchorKey: 'admission' });

    // On its day the pending review opens through the due work, and the sweep enrols nobody twice.
    at(w, days(60));
    await runDue(w.t.ctx);
    const [open] = await reviewsOf(w, later.relationshipId);
    expect(open).toMatchObject({ state: 'collecting', reviewingManagerPersonId: w.manager.personId });
    at(w, days(61));
    await runDue(w.t.ctx);
    expect(await reviewsOf(w, later.relationshipId)).toHaveLength(1);
    expect(await reviewsOf(w, w.ana.relationshipId)).toHaveLength(0);
  });

  it('keeps to the minimum days since admission, and cancels the pending reviews of a retired programme', async () => {
    const w = await world();
    const { templateId } = await published(w, 'programme-min');
    const later = w.t.people.addRelationship({ name: 'Leo Novo', legalEntityId: w.legalEntityId, start: days(-30), managerId: w.manager.relationshipId });
    const strict = await saveProgramme(w.t.ctx, {
      name: 'Strict', templateId, anchor: { kind: 'admission', parameters: { days: 120 } }, offsets: OFFSETS, rule: { include: [later.relationshipId], minDaysSinceAdmission: 200 },
    });
    expect((await activated(w, strict)).reviews.pending).toBe(0);
    const loose = await saveProgramme(w.t.ctx, { name: 'Loose', templateId, anchor: { kind: 'admission', parameters: { days: 120 } }, offsets: OFFSETS, rule: { include: [later.relationshipId] } });
    const active = await activated(w, loose);
    expect(active.reviews.pending).toBe(1);
    const retired = await expectAuditEvent(w.t, { action: 'performance.review.cancelled', reason: 'programme_retired' }, () => setProgrammeState(w.t.ctx, { programmeId: active.id, state: 'retired' }, { expectedVersion: active.version }));
    expect(retired.reviews).toEqual({ pending: 0, running: 0, ended: 1 });
  });
});

describe('the trial term anchor', () => {
  it('lets Journeys cite matching released evidence, without letting Performance decide the trial', async () => {
    const w = await world();
    const term = { end: days(10), sequence: 1 };
    fakeTrialTerms().set(w.ana.relationshipId, term);
    perTest.push(serveTrialTerms({ async trialOn(_ctx, { relationshipId }) {
      return relationshipId === w.ana.relationshipId ? term : null;
    } }));
    await grantFor(w.t, w.t, { capabilities: ['huvela.journeys.view', 'huvela.journeys.manage', 'huvela.performance.results_read'] });
    const { templateId } = await published(w, 'trial-evidence', managerOnly(w));
    await activated(w, await saveProgramme(w.t.ctx, {
      name: 'Early-tenure review', templateId, anchor: { kind: 'trial_term_end' }, offsets: EARLY, rule: { include: [w.ana.relationshipId] },
    }));
    const [cycle] = (await cycles(w.t.ctx, {})).filter(item => item.origin === 'programme');
    const [entry] = await cycleReviews(w.t.ctx, { cycleId: cycle!.id });
    const reviewId = entry!.id;
    const openTrial = defineCommand('test.openTrialEvidenceReview', async (ctx, _input: Record<string, never>) => {
      await onTrialReviewDue(ctx, { relationshipId: w.ana.relationshipId, termEnd: term.end });
    });
    await openTrial(w.t.ctx, {});
    const [trial] = await trialReviews(w.t.ctx, {});
    expect(trial?.performanceEvidence).toBeNull();
    const manager = w.manager.user!.ctx;
    const raterId = await formOf(w.manager, reviewId);
    await submitForm(manager, { raterId, answers: answersFor((await form(manager, { raterId })).form, 4) });
    await submitConclusion(manager, { reviewId, summary: 'Aprendeu a rotina da equipe.', decidedRating: 'meets' }, { expectedVersion: (await review(manager, { reviewId })).version });
    const released = await releaseReview(manager, { reviewId });
    expect((await trialReviews(w.t.ctx, {}))[0]?.performanceEvidence).toEqual({ reviewId, versionId: released.resultVersionId, contested: false });
    const recommendation = { trialReviewId: trial!.id, outcome: 'keep' as const, resultVersionId: released.resultVersionId };
    await expect(recommendTrialOutcome(w.t.ctx, { ...recommendation, resultVersionId: newId() }, { expectedVersion: trial!.version }))
      .rejects.toMatchObject({ details: { rule: 'performance_evidence_unavailable' } });
    const saved = await expectAuditEvent(w.t, { action: 'performance.result.used' }, () => recommendTrialOutcome(w.t.ctx, recommendation, { expectedVersion: trial!.version }));
    expect(saved).toMatchObject({ state: 'recommended', approvalCaseId: expect.any(String) });
    await contestResult(w.ana.user!.ctx, { reviewId, ground: 'other', text: 'Gostaria de conferir a avaliação.' });
    expect((await trialReviews(w.t.ctx, {}))[0]?.performanceEvidence?.contested).toBe(true);
    await expect(recommendTrialOutcome(w.t.ctx, recommendation, { expectedVersion: saved.version }))
      .rejects.toMatchObject({ details: { rule: 'performance_evidence_unavailable' } });
  });

  it('moves a pending review to an extended term and flags a started one, which keeps its course while the new term is enrolled', async () => {
    const w = await world();
    const terms = fakeTrialTerms();
    const { templateId } = await published(w, 'trial-90', managerOnly(w));
    const waiting = w.t.people.addRelationship({ name: 'Ivo Espera', legalEntityId: w.legalEntityId, start: days(-5), managerId: w.manager.relationshipId });
    const started = w.t.people.addRelationship({ name: 'Rui Começou', legalEntityId: w.legalEntityId, start: days(-30), managerId: w.manager.relationshipId });
    terms.set(waiting.relationshipId, { end: days(40), sequence: 1 });
    terms.set(started.relationshipId, { end: days(15), sequence: 1 });
    const created = await saveProgramme(w.t.ctx, {
      name: 'Trial review', templateId, anchor: { kind: 'trial_term_end' }, offsets: EARLY, rule: { include: [waiting.relationshipId, started.relationshipId] },
    });
    await activated(w, created);
    expect(await reviewsOf(w, waiting.relationshipId)).toMatchObject([{ state: 'pending', anchorKey: 'trial-1', anchorDate: days(40), opensOn: days(16) }]);
    expect(await reviewsOf(w, started.relationshipId)).toMatchObject([{ state: 'collecting', anchorKey: 'trial-1', flags: [] }]);

    // Both trials are extended; the people area announces the contract change.
    terms.set(waiting.relationshipId, { end: days(85), sequence: 2 });
    terms.set(started.relationshipId, { end: days(60), sequence: 2 });
    for (const subject of [waiting, started]) {
      await announce(w.t.ctx, { data: {
        movementId: newId(), relationshipId: subject.relationshipId, personId: subject.personId, legalEntityId: w.legalEntityId, type: 'contract_change', reasonClass: null,
        effectiveDate: days(20), factGroups: ['contract_terms'], correctsMovementId: null, batchId: null,
      } });
    }
    expect(await drainOutbox(w.t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });

    const [moved] = await reviewsOf(w, waiting.relationshipId);
    expect(moved).toMatchObject({ state: 'pending', anchorKey: 'trial-2', anchorDate: days(85), opensOn: days(61) });
    const moves = (await auditEventsOf(w.t)).filter(event => event.action === 'performance.review.redated');
    expect(moves).toHaveLength(1);
    const startedReviews = (await reviewsOf(w, started.relationshipId)).sort((a, b) => (a.anchorKey! < b.anchorKey! ? -1 : 1));
    expect(startedReviews).toMatchObject([
      { state: 'collecting', anchorKey: 'trial-1', flags: ['anchor_moved'] },
      { state: 'pending', anchorKey: 'trial-2', anchorDate: days(60) },
    ]);
    expect((await auditEventsOf(w.t)).map(event => event.action)).toContain('performance.review.flagged');

    // Reading again changes nothing.
    await announce(w.t.ctx, { data: {
      movementId: newId(), relationshipId: started.relationshipId, personId: started.personId, legalEntityId: w.legalEntityId, type: 'contract_change', reasonClass: null,
      effectiveDate: days(20), factGroups: ['contract_terms'], correctsMovementId: null, batchId: null,
    } });
    await drainOutbox(w.t.ctx);
    expect(await reviewsOf(w, started.relationshipId)).toHaveLength(2);
  });
});

describe('the Brazil pack\'s early-tenure preset', () => {
  it('is offered but off by default, manager-only, and limited to the Legal Entities of its pack', async () => {
    const w = await world();
    const brazil = await createLegalEntity(w.t.ctx, {
      country: 'BR',
      taxId: cnpjOf(fictionalCnpjRoot('performance-programmes:alpha'), 1),
      legalName: 'Alfa Avaliações Ltda.',
      currency: 'BRL',
      timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const options = await programmeOptions(w.t.ctx, {});
    expect(options.anchors.map(anchor => anchor.code)).toEqual(expect.arrayContaining(['admission', 'anniversary', 'trial_term_end']));
    const preset = options.presets.find(entry => entry.code === 'early_tenure');
    expect(preset).toMatchObject({ anchor: { kind: 'trial_term_end' }, offsets: EARLY, managerOnly: true, legalEntityIds: [brazil.id] });
    expect(await programmes(w.t.ctx, {}), 'nothing is on by itself').toEqual([]);

    const { templateId: both } = await published(w, 'both-relations');
    await expect(saveProgramme(w.t.ctx, { name: 'Início de vínculo', templateId: both, preset: 'early_tenure' }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'preset_manager_only' } });
    const { templateId: manager } = await published(w, 'early-tenure', managerOnly(w));
    await expect(saveProgramme(w.t.ctx, { name: 'Início de vínculo', templateId: manager, preset: 'early_tenure', rule: { predicates: [{ kind: 'legal_entity', values: [w.legalEntityId] }] } }))
      .rejects.toMatchObject({ details: { rule: 'preset_outside_pack' } });
    const made = await saveProgramme(w.t.ctx, { name: 'Início de vínculo', templateId: manager, preset: 'early_tenure', anchor: { kind: 'admission' }, offsets: OFFSETS });
    expect(made).toMatchObject({
      state: 'draft',
      preset: { code: 'early_tenure', labelKey: 'huvela.performance.pack_br.presets.early_tenure.name' },
      anchor: { kind: 'trial_term_end' },
      offsets: EARLY,
      rule: { predicates: [{ kind: 'legal_entity', values: [brazil.id] }] },
    });
    expect(TODAY).toBe('2026-11-14');
  });
});
