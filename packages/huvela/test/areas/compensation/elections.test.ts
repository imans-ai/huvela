import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../../huvela.app';
import ownChoicesRoute from '../../../server/api/huvela/ui/compensation/me/choices.get';
import { enrolments, myBenefits, publishPlanVersion, requestEnrolment, requestMyEnrolment, savePlan } from '../../../server/areas/benefits';
import { applyDefaultElections, confirmLifeEvent, declareLifeEvent, elections, generateStatements, myChoices, openWindow, openWindows, publishProgramVersion, saveElection, saveProgram, submitElection, totalReward } from '../../../server/areas/compensation';
import { getDocument, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { privacy as documentPrivacy } from '../../../server/kernel/documents/privacy';
import { register } from '../../../server/composition/compensation/rewards';
import { privacy } from '../../../server/areas/compensation/rewards/privacy';
import { privacy as variablePrivacy } from '../../../server/areas/compensation/variable/privacy';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

register();
registerProcessingDeclarations([...privacy, ...variablePrivacy].map(declaration => ({ module: 'compensation', declaration })));
registerProcessingDeclarations(documentPrivacy.map(declaration => ({ module: 'documents', declaration })));
registerDefaults('documents', documentDefaults);
const from = LocalDate.parse('2025-01-01');
const deadline = Instant.parse('2025-06-03T12:00:00Z');
const effectiveFrom = LocalDate.parse('2025-06-04');

async function world(asViewer = false) {
  const clock = manualClock(Instant.parse('2025-06-01T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  const [entity] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.benefit_choices.manage', 'huvela.benefits.manage', 'huvela.benefits.view', 'huvela.documents.manage', 'huvela.documents.view'], dataClasses: ['compensation', 'employment', 'payroll_financial', 'personal_identity'] });
  const own = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: entity!, start: from });
  const other = t.people.addRelationship({ name: 'Fictional colleague', legalEntityId: entity!, start: from });
  const worker = await t.asUser({ id: 'election-worker' }, { permissions: asViewer ? huvelaApp.suggestedRoles.viewer : ['huvela.benefit_choices.elect', 'huvela.compensation.read', 'huvela.benefits.self', 'huvela.payroll_financial.read', 'huvela.documents.view_own', 'huvela.personal_identity.read', 'huvela.self.use'] });
  await linkFor(t, worker, own.personId);
  const plan = async (name: string, kind: 'meal' | 'education', codes: string[]) => {
    const row = await savePlan(t.ctx, { name, kind, delivery: 'provider' });
    await publishPlanVersion(t.ctx, { planId: row.id, legalEntityId: entity!, from, source: 'policy', mode: 'self_service', currency: 'EUR', counting: 'fixed_monthly',
      options: codes.map(code => ({ code, name: `${name} ${code}`, employer: '100', employee: '0' })) });
    return row.id;
  };
  const meal = await plan('Meal', 'meal', ['standard']);
  const education = await plan('Education', 'education', ['standard', 'advanced']);
  const program = await saveProgram(t.ctx, { legalEntityId: entity!, name: 'Flexible benefits', terms: {
    unit: 'points', wallets: [{ code: 'food', limit: '100', categories: ['meal'] }, { code: 'flex', limit: '50', categories: ['education'] }],
    menu: [
      { code: 'meal', planId: meal, option: 'standard', wallet: 'food', category: 'meal', price: '100', locked: true },
      { code: 'course', planId: education, option: 'standard', wallet: 'flex', category: 'education', price: '50' },
    ], defaults: [],
  } });
  const published = await publishProgramVersion(t.ctx, { programId: program.id }, { expectedVersion: 1 });
  const window = await openWindow(t.ctx, { programVersionId: published.id, kind: 'annual', relationshipIds: [own.relationshipId, other.relationshipId],
    opensAt: clock.now(), closesAt: deadline, effectiveFrom });
  const [view] = await openWindows(worker.ctx, { self: true });
  return { t, worker, own, other, window, view: view!, clock, meal, education, published };
}

describe('benefit elections', () => {
  it('shows the Employee persona its active choice and lets the worker request an offered enrolment', async () => {
    const { t, worker, own, other, window, meal, education } = await world(true);
    const choices = await myChoices(worker.ctx, {});
    expect(choices.windows).toEqual([expect.objectContaining({ id: window.id, options: expect.arrayContaining([expect.objectContaining({ code: 'course', eligible: true })]) })]);
    const benefits = await myBenefits(worker.ctx, {});
    const plan = benefits.relationships.find(row => row.relationshipId === own.relationshipId)?.plans.find(row => row.id === education);
    expect(plan).toMatchObject({ eligible: true, enrolmentOffer: { options: expect.arrayContaining([{ code: 'standard', name: 'Education standard' }]) } });
    await expect(requestMyEnrolment(worker.ctx, { relationshipId: own.relationshipId, planId: education, option: 'standard', quoteToken: plan!.enrolmentOffer!.quoteToken }))
      .resolves.toMatchObject({ state: 'saved', requestState: 'approved' });
    const choice = choices.windows[0]!;
    const saved = await saveElection(worker.ctx, { electionId: choice.electionId, codes: [] }, { expectedVersion: choice.version });
    await expect(submitElection(worker.ctx, { electionId: saved.id }, { expectedVersion: saved.version })).resolves.toMatchObject({ details: { state: 'enrolled' } });
    expect(await enrolments(worker.ctx, { relationshipId: own.relationshipId, date: effectiveFrom, self: true }))
      .toEqual(expect.arrayContaining([expect.objectContaining({ planId: meal }), expect.objectContaining({ planId: education })]));
    expect(await elections(worker.ctx, { self: true, relationshipId: other.relationshipId })).toEqual([]);
    expect(await enrolments(worker.ctx, { relationshipId: other.relationshipId, date: effectiveFrom, self: true })).toEqual([]);
    const colleague = (await elections(t.ctx, { relationshipId: other.relationshipId }))[0]!;
    await expect(saveElection(worker.ctx, { electionId: colleague.id, codes: [] })).rejects.toMatchObject({ code: 'no_access' });
    await expect(requestEnrolment(worker.ctx, { relationshipId: other.relationshipId, planId: education, date: effectiveFrom, option: 'standard', channel: 'self' }))
      .rejects.toMatchObject({ code: 'no_access' });
  });

  it('projects only the worker’s window; hands over the saved, versioned election to Benefits', async () => {
    const { t, own, other, worker, view, meal, education } = await world();
    expect(view.options.every(({ eligible }) => eligible)).toBe(true);
    expect(await elections(worker.ctx, { self: true, relationshipId: other.relationshipId })).toEqual([]);
    expect(await elections(t.ctx, {})).toHaveLength(2);
    const saved = await saveElection(worker.ctx, { electionId: view.electionId, codes: ['course'] }, { expectedVersion: view.version });
    await expect(submitElection(worker.ctx, { electionId: saved.id }, { expectedVersion: view.version })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(worker, { action: 'compensation.election.handed_over' }, async () => {
      const result = await submitElection(worker.ctx, { electionId: saved.id }, { expectedVersion: saved.version });
      expect(result.details).toMatchObject({ state: 'enrolled', defaulted: false });
    });
    const records = await enrolments(worker.ctx, { relationshipId: own.relationshipId, date: effectiveFrom, self: true });
    expect(new Set(records.map(row => row.planId))).toEqual(new Set([meal, education]));
  });

  it('returns the Benefits rejection and rolls back the other enrolment in the batch', async () => {
    const { t, own, worker, view, education } = await world();
    await requestEnrolment(t.ctx, { planId: education, relationshipId: own.relationshipId, date: from, option: 'advanced', channel: 'hr' });
    const saved = await saveElection(worker.ctx, { electionId: view.electionId, codes: ['course'] });
    const result = await submitElection(worker.ctx, { electionId: saved.id });
    expect(result.details).toMatchObject({ state: 'rejected', reason: 'benefits.enrolment_exists' });
    expect(await enrolments(worker.ctx, { relationshipId: own.relationshipId, date: effectiveFrom, self: true })).toHaveLength(1);
  });

  it('applies the program default at the exact deadline and only once', async () => {
    const { t, view, worker, window, clock } = await world();
    await expect(applyDefaultElections(t.ctx, { windowId: window.id })).rejects.toMatchObject({ details: { rule: 'compensation.window_not_closed' } });
    await saveElection(worker.ctx, { electionId: view.electionId, codes: ['course'] });
    clock.set(deadline);
    await expect(submitElection(worker.ctx, { electionId: view.electionId })).rejects.toMatchObject({ details: { rule: 'compensation.window_closed' } });
    const results = await applyDefaultElections(t.ctx, { windowId: window.id });
    expect(results).toHaveLength(2);
    expect(results.every(({ details }) => details.defaulted && details.state === 'enrolled' && details.lines[0]?.code === 'meal' && details.lines.length === 1)).toBe(true);
    expect(await applyDefaultElections(t.ctx, { windowId: window.id })).toEqual([]);
  });

  it('confirms a worker’s documented Life Event and limits the new window to affected categories', async () => {
    const { t, own, worker, clock, published } = await world();
    await ensureDefaults(t.ctx, { module: 'documents' });
    const evidence = await storeDocument(t.ctx, { type: 'other', title: 'Fictional Life Event evidence', dataClass: 'personal_identity',
      relationshipId: own.relationshipId, file: { name: 'evidence.html', bytes: new TextEncoder().encode('<p>Fictional evidence</p>'), generated: 'text/html' } });
    expect((await getDocument(worker.ctx, { id: evidence.id })).id).toBe(evidence.id);
    const event = await declareLifeEvent(worker.ctx, { relationshipId: own.relationshipId, kind: 'relocation', occurredOn: LocalDate.parse('2025-06-01'), evidenceId: evidence.id });
    const opened = await expectAuditEvent(t, { action: 'compensation.life_event.confirmed' }, () => confirmLifeEvent(t.ctx, {
      lifeEventId: event.id, categories: ['education'], programVersionId: published.id, opensAt: clock.now(), closesAt: deadline, effectiveFrom,
    }, { expectedVersion: event.version }));
    const shown = (await openWindows(worker.ctx, { self: true })).find(row => row.id === opened.id);
    expect(shown?.options.map(({ code }) => code)).toEqual(['course']);
    await expect(saveElection(worker.ctx, { electionId: shown!.electionId, codes: ['meal'] })).rejects.toMatchObject({ details: { rule: 'compensation.category_outside_window' } });
  });

  it('values an enrolment from Benefits with its source and generates an issued snapshot', async () => {
    const { t, own, worker, view } = await world();
    await ensureDefaults(t.ctx, { module: 'documents' });
    const saved = await saveElection(worker.ctx, { electionId: view.electionId, codes: [] });
    await submitElection(worker.ctx, { electionId: saved.id });
    const result = await totalReward(t.ctx, { relationshipId: own.relationshipId, asOf: effectiveFrom });
    expect(result.rows[0]?.lines).toContainEqual({ kind: 'benefit', source: 'estimated', benefitSource: 'policy', name: 'Meal', amount: '1200.00', currency: 'EUR' });
    const [snapshot] = await expectAuditEvent(t, { action: 'compensation.total_reward.generated' }, () => generateStatements(t.ctx, { relationshipIds: [own.relationshipId], asOf: effectiveFrom }));
    expect(await getDocument(t.ctx, { id: snapshot!.id })).toMatchObject({ relationshipId: own.relationshipId, title: 'Total Reward Statement', current: { state: 'issued' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/compensation/me/choices',
  route: ownChoicesRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const own = t.people.addRelationship({ name: 'Fictional worker', legalEntityId: legalEntityId!, start: from });
    await linkFor(t, t, own.personId);
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { windows: [], elections: [], relationships: [] } }),
});
