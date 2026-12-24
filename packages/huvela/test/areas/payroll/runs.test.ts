/**
 * Payroll runs through the `payroll` entry point (ADR 0052): Processor Engagements and
 * codes, a run opened for a Pay Schedule and a period, its Input Set from the `pay` and `people`
 * sources and an entry, its findings and waivers, submission, approval by a payroll approver who
 * prepared nothing (every preparer excluded), the Period Lock and the package fixed at approval, a
 * change found at approval that sends the run back with what moved, rendering, download, dispatch,
 * refusal and revision n+1, the Brazilian deadline and classification rules, typed refusals, audit
 * events and access cases.
 *
 * Hires go through the `people` entry point with the test placement and base pay; the fake people
 * port answers with the `people` area's own adapter.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { addIdentifier, confirmRelationship, createExternalParty, createPerson, draftRelationship, peoplePortAdapter } from '../../../server/areas/people';
import { approveProviderFile, prepareProviderFile, publishPlanVersion, requestEnrolment, savePlan } from '../../../server/areas/benefits';
import { PAYROLL_APPROVER_PROFILE, elementByCode, installStarterElements, payElements, paySchedules } from '../../../server/areas/pay';
import {
  type RunView, addEntry, cancelRun, engagements, inputMappings, inputSet, openRun, packageFile, recordDispatch, recordRefusal, refreshInputs, removeEntry, runBoard,
  registerFindingCheck, runDetail, runFindings, runKinds, runPackages, runPerson, saveEngagement, saveInputMapping, saveProcessorCodes, submitRun, waiveFinding,
  decideLateInput, lateInputs, openSupplementaryRun, registerIndividualRunFacts, requestIndividualRun,
} from '../../../server/areas/payroll';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { privacy } from '../../../server/areas/payroll/privacy';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseTrail, decideCase } from '../../../server/kernel/approvals';
import { type Id, newId } from '../../../server/kernel/ids';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import inputsRoute from '../../../server/api/huvela/ui/payroll/runs/[runId]/inputs.get';
import lateInputsRoute from '../../../server/api/huvela/ui/payroll/late-inputs.get';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts } from '../people/placement';
import { hire as hireVacationWorker, settle as settleTimeOff, world as vacationWorld } from '../time-off/world';
import { programVacation, reconcile, vacationOf } from '../../../server/areas/time-off';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage'];
const PAYROLL = ['huvela.payroll.view', 'huvela.payroll.prepare', 'huvela.payroll.exchange', 'huvela.payroll.waive', 'huvela.pay.view', 'huvela.payroll_financial.read'] as const;
const DECIDE = ['huvela.approvals.decide', 'huvela.payroll.view', 'huvela.payroll.approve', 'huvela.payroll.waive', 'huvela.payroll.reopen', 'huvela.pay.view', 'huvela.payroll_financial.read'] as const;

beforeAll(() => {
  registerDefaults('access', accessDefaults);
  registerDefaults('payroll', payrollDefaults);
});

let names = 0;

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

async function person(t: TestContext, cpfSeed: string | null = null): Promise<Id> {
  names += 1;
  const created = await createPerson(t.ctx, { civilIdentity: { legalName: `Rita Lopes ${names}`, givenNames: 'Rita', familyNames: `Lopes ${names}`, birthDate: day('1990-05-02') } });
  if (cpfSeed !== null) await addIdentifier(t.ctx, { personId: created.id, scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`payroll-runs-test:${cpfSeed}`) });
  return created.id;
}

interface Hired {
  readonly relationshipId: Id;
  readonly personId: Id;
}

async function hire(t: TestContext, legalEntityId: Id, input: { start?: string; cpf?: string; basePay?: Record<string, unknown> } = {}): Promise<Hired> {
  const personId = await person(t, input.cpf ?? null);
  const drafted = await draftRelationship(t.ctx, {
    personId,
    legalEntityId,
    kind: 'employee',
    start: day(input.start ?? '2026-01-05'),
    contractTerms: {},
    facts: await placementFacts(t, legalEntityId, input.basePay ? { base_pay: input.basePay } : {}),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  return { relationshipId: drafted.relationship.id, personId };
}

/**
 * A user with the Host Permissions given, linked to a Person who works for `worksAt` (a worker's
 * Actor Stage opens the payroll capabilities; working elsewhere keeps them off the run).
 */
async function user(t: TestContext, id: string, permissions: readonly string[], worksAt: Id): Promise<TestContext> {
  const someone = await t.asUser({ id, name: id }, { permissions: permissions as `${string}.${string}.${string}`[] });
  await linkFor(t, someone, (await hire(t, worksAt)).personId);
  return someone;
}

async function grantReference(t: TestContext, holder: TestContext, key: string, legalEntityIds: readonly Id[]): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key);
  if (!profile) throw new Error(`No reference profile ${key}`);
  await grantAccess(admin.ctx, { userId: holder.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test', reason: 'Test' });
}

interface World {
  readonly t: TestContext;
  readonly pt: Id;
  readonly other: Id;
  readonly schedule: Id;
  readonly ana: Hired;
  readonly bia: Hired;
  /** Prepares runs: payroll codes over the entity, every class. */
  readonly analyst: TestContext;
  /** Adds an entry and also holds the payroll approver profile: a preparer who may not decide. */
  readonly adder: TestContext;
  /** Holds the payroll approver profile and prepares nothing. */
  readonly approver: TestContext;
}

async function world(existing?: { t: TestContext; legalEntityId: Id; otherLegalEntityId: Id }): Promise<World> {
  const t = existing?.t ?? await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [...PEOPLE, ...PAYROLL] });
  const [pt, other] = existing ? [existing.legalEntityId, existing.otherLegalEntityId] : await testLegalEntities(t, 2);
  const ana = await hire(t, pt!);
  const bia = await hire(t, pt!, { start: '2026-11-09' });
  await installStarterElements(t.ctx, { legalEntityId: pt! });
  const schedule = (await paySchedules(t.ctx, { legalEntityId: pt! })).find(item => item.isDefault)!.id;
  const engagement = await saveEngagement(t.ctx, { legalEntityId: pt!, kind: 'external', processorName: 'Gabinete Teste', validFrom: day('2025-01-01') });
  await saveProcessorCodes(t.ctx, { engagementId: engagement.id, validFrom: day('2025-01-01'), codes: (await payElements(t.ctx, {})).map((element, index) => ({ elementId: element.id, code: String(100 + index) })) });
  const analyst = await user(t, 'analyst', [...PAYROLL], other!);
  await grantFor(t, analyst, { capabilities: [...PAYROLL], legalEntityIds: [pt!] });
  const adder = await user(t, 'adder', [...PAYROLL, ...DECIDE], other!);
  await grantFor(t, adder, { capabilities: [...PAYROLL], legalEntityIds: [pt!] });
  await grantReference(t, adder, PAYROLL_APPROVER_PROFILE, [pt!]);
  const approver = await user(t, 'approver', [...DECIDE], other!);
  await grantReference(t, approver, PAYROLL_APPROVER_PROFILE, [pt!]);
  return { t, pt: pt!, other: other!, schedule, ana, bia, analyst, adder, approver };
}

const november = (w: World, extra: { id?: Id } = {}) => openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-11-15'), runKind: 'regular', ...extra });
const actionsOn = async (t: TestContext, id: Id) => (await auditEventsOf(t)).filter(event => event.subject.id === id).map(event => event.action);

/** Opens November, collects it, adds an entry by `adder` and submits it as the analyst. */
async function submitted(w: World): Promise<RunView> {
  const run = await november(w);
  await refreshInputs(w.analyst.ctx, { runId: run.id });
  const bonus = await elementByCode(w.t.ctx, 'bonus');
  await addEntry(w.adder.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: bonus!.id, calculation: { kind: 'rate_of_base', rate: '0.10' }, note: 'Cobertura de férias.' });
  const current = await runDetail(w.analyst.ctx, { runId: run.id });
  return submitRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: current.version });
}

describe('opening a run and its Input Set', () => {
  it('opens a run for a schedule, a period and a kind, with the engagement in force copied onto it', async () => {
    const w = await world();
    expect((await runKinds(w.t.ctx, { legalEntityId: w.pt })).map(kind => kind.code)).toEqual(['regular']);
    const run = await november(w);
    expect(run).toMatchObject({
      state: 'open',
      revision: 1,
      periodKey: '2026-11',
      periodFrom: day('2026-11-01'),
      periodTo: day('2026-11-30'),
      paymentDeadline: null,
      paymentDeadlineStatus: 'none',
      engagement: { kind: 'external', processorName: 'Gabinete Teste' },
    });
    expect(await actionsOn(w.t, run.id)).toContain('payroll.payroll_run.opened');
    await expect(november(w)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'run_exists' } });
    await expect(openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-11-15'), runKind: 'vacation' })).rejects.toMatchObject({ details: { rule: 'run_kind' } });
    await expect(openRun(w.analyst.ctx, { legalEntityId: w.other, payScheduleId: w.schedule, periodDate: day('2026-11-15'), runKind: 'regular' })).rejects.toMatchObject({ details: { rule: 'schedule_other_entity' } });
    expect((await engagements(w.t.ctx, { legalEntityId: w.pt }))[0]).toMatchObject({ processorName: 'Gabinete Teste', codes: expect.any(Number) });
  });

  it('collects base pay as dated segments with day counts and the rate they refer to, never a prorated amount', async () => {
    const w = await world();
    const run = await november(w);
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const view = await inputSet(w.analyst.ctx, { runId: run.id });
    expect(view.setState).toBe('working');
    const lines = new Map(view.people.map(item => [item.relationshipId, item.lines]));
    expect(lines.get(w.ana.relationshipId)).toEqual([expect.objectContaining({ elementCode: 'base_salary', source: 'pay', quantity: '30', unit: 'days', from: day('2026-11-01'), to: day('2026-11-30'), amount: null, referenceAmount: '3500.0000', referenceUnit: 'monthly', derivationKind: 'fact' })]);
    // Hired on the 9th: twenty-two days, and no amount.
    expect(lines.get(w.bia.relationshipId)).toEqual([expect.objectContaining({ quantity: '22', from: day('2026-11-09'), amount: null })]);
    const detail = await runDetail(w.analyst.ctx, { runId: run.id });
    expect(detail.set).toMatchObject({ people: 2, lines: 2, sources: expect.arrayContaining([expect.objectContaining({ id: 'pay', readiness: 'ready' }), expect.objectContaining({ id: 'people', readiness: 'ready' })]) });
    const person = await runPerson(w.analyst.ctx, { runId: run.id, relationshipId: w.bia.relationshipId });
    expect(person.facts.map(fact => fact.factType).sort()).toEqual(['pay.base_segment', 'people.employment']);
    expect(await actionsOn(w.t, run.id)).toContain('payroll.payroll_run.refreshed');
  });

  it('collects approved provider credit as context, without creating a deduction', async () => {
    const w = await world();
    const benefits = ['huvela.benefits.manage', 'huvela.benefits.view'];
    await grantFor(w.t, w.t, { capabilities: benefits });
    const reviewer = await w.t.asUser({ id: 'benefits-reviewer' }, { permissions: 'all' });
    await grantFor(w.t, reviewer, { capabilities: benefits });
    const { id: providerId } = await createExternalParty(w.t.ctx, { type: 'organization', name: 'Fictional Provider', country: 'PT', roles: ['provider'] });
    const start = day('2026-11-01');
    const plan = await savePlan(w.t.ctx, { name: 'Fictional meal benefit', kind: 'meal', delivery: 'card' });
    await publishPlanVersion(w.t.ctx, { planId: plan.id, legalEntityId: w.pt, from: start, providerId, source: 'policy', mode: 'hr_only',
      currency: 'EUR', counting: 'fixed_monthly', options: [{ code: 'standard', name: 'Standard', employer: '20', employee: '0' }] });
    const enrolment = await requestEnrolment(w.t.ctx, { planId: plan.id, relationshipId: w.ana.relationshipId, option: 'standard', date: start, channel: 'hr' });
    const file = await prepareProviderFile(w.t.ctx, { providerId, cutoff: start, enrolmentIds: [enrolment.id], creditPeriod: { from: start, to: LocalDate.endOfMonth(start) } });
    await approveProviderFile(reviewer.ctx, { fileId: file.id }, { expectedVersion: file.version });
    const run = await november(w);
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const person = await runPerson(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId });
    expect(person.facts).toEqual(expect.arrayContaining([expect.objectContaining({ factType: 'benefits.credit_order', quantity: '1', from: start })]));
    expect(person.lines.map(line => line.elementCode)).toEqual(['base_salary']);
  });

  it('adds and removes an entry of an open run, valued with a Calculation Kind and rounded once', async () => {
    const w = await world();
    const run = await november(w);
    const bonus = await elementByCode(w.t.ctx, 'bonus');
    const entry = await addEntry(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: bonus!.id, calculation: { kind: 'rate_of_base', rate: '0.0333' } });
    expect(await actionsOn(w.t, entry.id)).toContain('payroll.payroll_entry.added');
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const lines = (await runPerson(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId })).lines;
    // 3.33% of 3500.00 is 116.55, kept with four places as stored.
    expect(lines.find(line => line.entryId === entry.id)).toMatchObject({ amount: '116.5500', derivationKind: 'computed', source: 'entries' });
    await expect(addEntry(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: bonus!.id })).rejects.toMatchObject({ details: { rule: 'entry_empty' } });
    const base = await elementByCode(w.t.ctx, 'base_salary');
    await expect(addEntry(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: base!.id, amount: '10' })).rejects.toMatchObject({ details: { rule: 'element_recurring_only' } });
    const commission = await elementByCode(w.t.ctx, 'commission');
    await expect(addEntry(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: commission!.id, calculation: { kind: 'rate_of_base', rate: '0.1' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'calculation_not_allowed' } });
    await removeEntry(w.analyst.ctx, { runId: run.id, entryId: entry.id, reason: 'Lançada em duplicidade.' });
    expect(await actionsOn(w.t, entry.id)).toContain('payroll.payroll_entry.removed');
    await expect(removeEntry(w.analyst.ctx, { runId: run.id, entryId: entry.id, reason: 'De novo.' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('findings and waivers', () => {
  it('finds a missing Processor Code and lets someone who prepared nothing waive it with a reason', async () => {
    const w = await world();
    const run = await november(w);
    const engagement = (await engagements(w.t.ctx, { legalEntityId: w.pt }))[0]!;
    const base = await elementByCode(w.t.ctx, 'base_salary');
    await saveProcessorCodes(w.t.ctx, { engagementId: engagement.id, validFrom: day('2026-11-01'), codes: [{ elementId: base!.id, code: null }] });
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const findings = await runFindings(w.analyst.ctx, { runId: run.id });
    const missing = findings.findings.find(item => item.checkId === 'payroll.missing_processor_code');
    expect(missing).toMatchObject({ blocking: true, waivable: true, severity: 'block', key: `payroll.missing_processor_code:${base!.id}` });
    await expect(submitRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'blocking_findings', findings: [missing!.key] } });
    await expect(waiveFinding(w.approver.ctx, { runId: run.id, findingKey: missing!.key, reason: 'Ok' })).rejects.toMatchObject({ code: 'invalid_input' });
    const waived = await waiveFinding(w.approver.ctx, { runId: run.id, findingKey: missing!.key, reason: 'O escritório cadastra o código esta semana.' });
    expect(waived).toMatchObject({ blocking: false, waiver: { by: 'approver' } });
    expect((await runFindings(w.analyst.ctx, { runId: run.id })).blocking).toBe(0);
    expect(await actionsOn(w.t, run.id)).toContain('payroll.payroll_finding.waived');
  });

  it('refuses a waiver by a preparer and of a finding that is never waivable', async () => {
    const w = await world();
    const run = await november(w);
    const bonus = await elementByCode(w.t.ctx, 'bonus');
    await addEntry(w.adder.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: bonus!.id, amount: '50' });
    const engagement = (await engagements(w.t.ctx, { legalEntityId: w.pt }))[0]!;
    await saveProcessorCodes(w.t.ctx, { engagementId: engagement.id, validFrom: day('2026-11-01'), codes: [{ elementId: bonus!.id, code: null }] });
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const key = `payroll.missing_processor_code:${bonus!.id}`;
    await expect(waiveFinding(w.adder.ctx, { runId: run.id, findingKey: key, reason: 'Eu mesmo lancei.' })).rejects.toMatchObject({ details: { rule: 'waiver_by_preparer' } });
    await expect(waiveFinding(w.approver.ctx, { runId: run.id, findingKey: 'payroll.nothing:here', reason: 'Nada a dizer.' })).rejects.toMatchObject({ details: { rule: 'finding_gone' } });
  });
});

describe('submission and approval', () => {
  it('approves through a payroll approver who prepared nothing, taking one Period Lock and fixing the package', async () => {
    const w = await world();
    const run = await submitted(w);
    expect(run).toMatchObject({ state: 'in_review', approvalCaseId: expect.any(String) });
    // The analyst submitted and is the requester; the adder added an entry: both are preparers, excluded.
    await expect(decideCase(w.adder.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'approvals.not_an_approver' } });
    const trail = await caseTrail(w.approver.ctx, { caseId: run.approvalCaseId! });
    expect(trail.personsExcluded).toBe(true);
    await expect(addEntry(w.analyst.ctx, { runId: run.id, relationshipId: w.ana.relationshipId, elementId: (await elementByCode(w.t.ctx, 'bonus'))!.id, amount: '1' }))
      .rejects.toMatchObject({ details: { rule: 'run_not_open' } });
    expect((await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' })).state).toBe('approved');
    const approved = await runDetail(w.analyst.ctx, { runId: run.id });
    expect(approved).toMatchObject({ state: 'approved', approvedAt: expect.any(String), soleAuthority: false, set: { state: 'frozen' } });
    expect(await actionsOn(w.t, run.id)).toEqual(expect.arrayContaining(['payroll.payroll_run.submitted', 'payroll.payroll_run.approved']));
    const packages = await runPackages(w.analyst.ctx, { runId: run.id });
    expect(packages.packages).toEqual([expect.objectContaining({ revision: 1, state: 'rendering', contentHash: expect.stringMatching(/^[0-9a-f]{64}$/), supersedesHash: null })]);
    expect((await runFindings(w.analyst.ctx, { runId: run.id })).basis).toBe('frozen');
    // Rendering is Due Work; dispatch waits for it.
    await expect(recordDispatch(w.analyst.ctx, { runId: run.id, channel: 'download', recipient: 'Gabinete Teste' })).rejects.toMatchObject({ details: { rule: 'package_rendering' } });
    await runDue(w.t.ctx);
    const ready = (await runPackages(w.analyst.ctx, { runId: run.id })).packages[0]!;
    expect(ready).toMatchObject({ state: 'ready', fileSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const file = await packageFile(w.analyst.ctx, { packageId: ready.id });
    expect(file.name).toBe('payroll-2026-11-regular-r1.html');
    expect(file.html).toContain('id="huvela-package"');
    expect(file.html).toContain(ready.contentHash);
    expect(file.html).not.toMatch(/net pay|IRRF|INSS/i);
  });

  it('returns the run in review with what moved when a source changed between submission and approval', async () => {
    const w = await world();
    const run = await submitted(w);
    const other = await elementByCode(w.t.ctx, 'other_earning');
    await saveInputMapping(w.t.ctx, { legalEntityId: w.pt, factType: 'pay.base_segment', elementId: other!.id });
    expect((await inputMappings(w.t.ctx, { legalEntityId: w.pt })).find(row => row.factType === 'pay.base_segment')).toMatchObject({ origin: 'organization', elementId: other!.id });
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
    const back = await runDetail(w.analyst.ctx, { runId: run.id });
    expect(back).toMatchObject({ state: 'in_review', changedSinceSubmission: ['mapping'] });
    expect(back.approvalCaseId).not.toBe(run.approvalCaseId);
    expect(await actionsOn(w.t, run.id)).toContain('payroll.payroll_run.approval_voided');
    expect((await decideCase(w.approver.ctx, { caseId: back.approvalCaseId!, outcome: 'approved' })).state).toBe('approved');
    expect(await runDetail(w.analyst.ctx, { runId: run.id })).toMatchObject({ state: 'approved', changedSinceSubmission: [] });
  });

  it('sends a rejected run back to its preparers', async () => {
    const w = await world();
    const run = await submitted(w);
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'rejected', comment: 'Falta o adicional noturno de outubro.' });
    expect(await runDetail(w.analyst.ctx, { runId: run.id })).toMatchObject({ state: 'open', approvalCaseId: null });
    expect(await actionsOn(w.t, run.id)).toContain('payroll.payroll_run.rejected');
  });
});

describe('dispatch, refusal and the next revision', () => {
  it('dispatches the package, and a refusal opens revision 2 whose package names the one it supersedes', async () => {
    const w = await world();
    const run = await submitted(w);
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
    await runDue(w.t.ctx);
    const handed = await recordDispatch(w.analyst.ctx, { runId: run.id, channel: 'read_link', recipient: 'Gabinete Teste', note: 'Pacote disponível.' });
    expect(handed).toMatchObject({ state: 'handed_off', handedOffAt: expect.any(String) });
    await expect(recordRefusal(w.analyst.ctx, { runId: run.id, reason: 'Não' })).rejects.toMatchObject({ code: 'invalid_input' });
    const refused = await recordRefusal(w.analyst.ctx, { runId: run.id, reason: 'Falta a admissão de outubro no pacote.', onBehalfOf: 'Gabinete Teste' });
    expect(refused).toMatchObject({ state: 'open', revision: 2, approvalCaseId: null });
    const first = (await runPackages(w.analyst.ctx, { runId: run.id }));
    expect(first.refusals).toEqual([expect.objectContaining({ revision: 1, onBehalfOf: 'Gabinete Teste' })]);
    // Revision 2 carries the adder's entry, so the adder still prepared it.
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const resubmitted = await submitRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version });
    await expect(decideCase(w.adder.ctx, { caseId: resubmitted.approvalCaseId!, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'approvals.not_an_approver' } });
    await decideCase(w.approver.ctx, { caseId: resubmitted.approvalCaseId!, outcome: 'approved' });
    const packages = (await runPackages(w.analyst.ctx, { runId: run.id })).packages;
    expect(packages.map(item => item.revision)).toEqual([2, 1]);
    expect(packages[0]!.supersedesHash).toBe(packages[1]!.contentHash);
  });

  it('refuses to dispatch when something moved since approval', async () => {
    const w = await world();
    const run = await submitted(w);
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
    await runDue(w.t.ctx);
    const other = await elementByCode(w.t.ctx, 'other_earning');
    await saveInputMapping(w.t.ctx, { legalEntityId: w.pt, factType: 'pay.base_segment', elementId: other!.id });
    await expect(recordDispatch(w.analyst.ctx, { runId: run.id, channel: 'outside', recipient: 'Gabinete Teste' })).rejects.toMatchObject({ details: { rule: 'moved_since_approval' } });
    const changes = await lateInputs(w.analyst.ctx, { runId: run.id });
    const change = changes.find(row => row.relationshipId === w.ana.relationshipId)!;
    expect(change).toMatchObject({ sources: ['mapping'], disposition: null });
    await expect(decideLateInput(w.analyst.ctx, { runId: run.id, ...change, reason: '', disposition: 'no_effect' })).rejects.toMatchObject({ code: 'invalid_input' });
    await decideLateInput(w.analyst.ctx, { runId: run.id, ...change, reason: 'A revisão não altera este pagamento.', disposition: 'no_effect' });
    expect(await lateInputs(w.analyst.ctx, { runId: run.id })).toContainEqual(expect.objectContaining({ key: change.key, disposition: 'no_effect' }));
    expect(await actionsOn(w.t, run.id)).toContain('payroll.late_input.decided');
  });

  it('carries a processor notice to the next open period after dispatch', async () => {
    const w = await world();
    const run = await submitted(w);
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
    await runDue(w.t.ctx);
    await recordDispatch(w.analyst.ctx, { runId: run.id, channel: 'outside', recipient: 'Gabinete Teste' });
    const other = await elementByCode(w.t.ctx, 'other_earning');
    await saveInputMapping(w.t.ctx, { legalEntityId: w.pt, factType: 'pay.base_segment', elementId: other!.id });
    const change = (await lateInputs(w.analyst.ctx, { runId: run.id })).find(row => row.relationshipId === w.ana.relationshipId)!;
    const next = await openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-12-01'), runKind: 'regular' });
    await expect(decideLateInput(w.approver.ctx, { runId: run.id, ...change, disposition: 'difference_on', targetRunId: next.id,
      reason: 'Revisar a competência anterior.', benefitDifference: { snapshotId: next.id, amount: '20.00' },
    })).rejects.toMatchObject({ details: { rule: 'benefit_difference_evidence' } });
    await decideLateInput(w.approver.ctx, { runId: run.id, ...change, disposition: 'difference_on', targetRunId: next.id, reason: 'Revisar a competência anterior.' });
    await refreshInputs(w.analyst.ctx, { runId: next.id });
    expect((await runPerson(w.analyst.ctx, { runId: next.id, relationshipId: w.ana.relationshipId })).facts).toContainEqual(expect.objectContaining({ factType: 'late.processor_notice' }));
    const second = (await lateInputs(w.analyst.ctx, { runId: run.id })).find(row => row.relationshipId === w.bia.relationshipId)!;
    const decision = await openSupplementaryRun(w.approver.ctx, { runId: run.id, ...second, reason: 'Enviar fora do ciclo.' }, { expectedVersion: second.runVersion });
    const supplementary = await runDetail(w.analyst.ctx, { runId: decision.runId });
    expect(supplementary).toMatchObject({ runKind: 'supplementary', periodKey: run.periodKey, relationshipId: w.bia.relationshipId });
    await refreshInputs(w.analyst.ctx, { runId: supplementary.id });
    const correction = await runPerson(w.analyst.ctx, { runId: supplementary.id, relationshipId: w.bia.relationshipId });
    expect(correction.facts).toContainEqual(expect.objectContaining({ factType: 'late.processor_notice' }));
    expect(correction.lines).toEqual([]);
  });

  it('cancels a run before the hand-off, with a reason, closing its case', async () => {
    const w = await world();
    const run = await submitted(w);
    await expect(cancelRun(w.analyst.ctx, { runId: run.id, reason: ' ' }, { expectedVersion: run.version })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    const cancelled = await cancelRun(w.analyst.ctx, { runId: run.id, reason: 'Aberta no calendário errado.' }, { expectedVersion: run.version });
    expect(cancelled.state).toBe('cancelled');
    expect((await november(w)).state).toBe('open');
    expect((await runBoard(w.analyst.ctx, { legalEntityId: w.pt })).map(row => row.state).sort()).toEqual(['cancelled', 'open']);
  });
});

async function arrangeLate(w: World) {
  const run = await submitted(w);
  await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
  const other = await elementByCode(w.t.ctx, 'other_earning');
  await saveInputMapping(w.t.ctx, { legalEntityId: w.pt, factType: 'pay.base_segment', elementId: other!.id });
  const items = await lateInputs(w.analyst.ctx, { runId: run.id });
  const change = items.find(item => item.relationshipId === w.ana.relationshipId)!;
  await decideLateInput(w.analyst.ctx, { runId: run.id, ...change, disposition: 'no_effect', reason: 'Conferência da alteração.' });
  return { request: { method: 'GET' as const, query: { runId: run.id } }, markers: [w.ana.relationshipId] };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/payroll/late-inputs', route: lateInputsRoute,
  arrange: async (t) => {
    const [first, second] = await testLegalEntities(t, 2);
    const w = await world({ t, legalEntityId: first!, otherLegalEntityId: second! });
    return { method: 'GET', query: { runId: (await november(w)).id } };
  },
  population: { capability: 'huvela.payroll.view', expect: 'absent', arrange: async (t, subject) => arrangeLate(await world({ t, ...subject })) },
  dataClasses: { capability: 'huvela.payroll.view', classes: ['payroll_financial'], fields: ['reason'], arrange: async (t, subject) => arrangeLate(await world({ t, ...subject })) },
});

describe('access', () => {
  it('reads a run\'s people only inside the viewer\'s Grant, and never a package that lists people outside it', async () => {
    const w = await world();
    const run = await submitted(w);
    await decideCase(w.approver.ctx, { caseId: run.approvalCaseId!, outcome: 'approved' });
    await runDue(w.t.ctx);
    const elsewhere = await user(w.t, 'elsewhere', [...PAYROLL], w.other);
    await grantFor(w.t, elsewhere, { capabilities: [...PAYROLL], legalEntityIds: [w.other] });
    expect((await inputSet(elsewhere.ctx, { runId: run.id })).people).toEqual([]);
    expect((await inputSet(elsewhere.ctx, { runId: run.id })).outsideAccess).toBe(2);
    await expect(runPerson(elsewhere.ctx, { runId: run.id, relationshipId: w.ana.relationshipId })).rejects.toMatchObject({ code: 'not_found' });
    const pkg = (await runPackages(w.analyst.ctx, { runId: run.id })).packages[0]!;
    await expect(packageFile(elsewhere.ctx, { packageId: pkg.id })).rejects.toMatchObject({ code: 'no_access' });
    const blind = await user(w.t, 'blind', [...PAYROLL], w.other);
    await grantFor(w.t, blind, { capabilities: [...PAYROLL], legalEntityIds: [w.pt], dataClasses: ['directory', 'employment'] });
    const lines = (await inputSet(blind.ctx, { runId: run.id })).people.flatMap(item => item.lines);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every(line => !('amount' in line) && !('referenceAmount' in line))).toBe(true);
    await expect(packageFile(blind.ctx, { packageId: pkg.id })).rejects.toMatchObject({ code: 'no_access' });
  });

  it('shows a finding that reveals a restricted fact as a review notice to a viewer without payroll_restricted', async () => {
    const w = await world();
    const undo = registerFindingCheck({
      id: 'payroll.test_court_order',
      labelKey: 'huvela.payroll.findings.checks.base_pay_unknown',
      phase: 'before_handoff',
      severity: 'warn',
      waivable: true,
      restrictedReview: true,
      evaluate: (_ctx, { population }) => population.slice(0, 1).map(member => ({ key: `payroll.test_court_order:${member.relationshipId}`, relationshipId: member.relationshipId, personId: member.personId, params: { order: 'secret' }, fingerprint: 'f' })),
    });
    try {
      const run = await november(w);
      await refreshInputs(w.analyst.ctx, { runId: run.id });
      const seen = (await runFindings(w.analyst.ctx, { runId: run.id })).findings.find(item => item.checkId === 'payroll.test_court_order');
      expect(seen).toMatchObject({ labelKey: 'huvela.payroll.findings.restricted_review', relationshipId: null, personName: null, params: {} });
      const full = (await runFindings(w.t.ctx, { runId: run.id })).findings.find(item => item.checkId === 'payroll.test_court_order');
      expect(full).toMatchObject({ params: { order: 'secret' }, relationshipId: expect.any(String) });
    }
    finally {
      undo();
    }
  });

  it('declares what it holds in the Processing Registry', () => {
    expect(privacy.map(item => item.activity)).toEqual(expect.arrayContaining(['payroll.inputs', 'payroll.finding_waivers', 'payroll.handoff']));
    expect(privacy.every(item => item.dataClasses.every(dataClass => ['payroll_financial', 'payroll_restricted'].includes(dataClass)))).toBe(true);
    expect(privacy.find(item => item.activity === 'payroll.results')?.dataClasses).toContain('payroll_restricted');
  });
});

describe('a Brazilian run', () => {
  async function brazil(): Promise<{ w: World; br: Id; schedule: Id; worker: Hired }> {
    const w = await world();
    const entity = await createLegalEntity(w.t.ctx, {
      country: 'BR',
      taxId: cnpjOf(fictionalCnpjRoot(`payroll-runs-test:${names}`), 1),
      legalName: 'Empresa Teste Folha Ltda.',
      currency: 'BRL',
      timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const worker = await hire(w.t, entity.id, { cpf: `br-${names}` });
    await installStarterElements(w.t.ctx, { legalEntityId: entity.id, from: day('2026-01-05') });
    await grantFor(w.t, w.analyst, { capabilities: [...PAYROLL], legalEntityIds: [entity.id] });
    await grantReference(w.t, w.approver, PAYROLL_APPROVER_PROFILE, [entity.id]);
    return { w, br: entity.id, schedule: (await paySchedules(w.t.ctx, { legalEntityId: entity.id })).find(item => item.isDefault)!.id, worker };
  }

  it('opens one run from a confirmed vacation programming event', async () => {
    const w = await vacationWorld();
    await grantFor(w.t, w.t, { capabilities: [...PAYROLL, 'huvela.time_off.program', 'huvela.documents.manage'] });
    const worker = await hireVacationWorker(w, { legalEntityId: w.brazil, start: '2024-03-04' });
    await settleTimeOff(w);
    await reconcile(w.t.ctx, { relationshipId: worker.id });
    const view = await vacationOf(w.t.ctx, { relationshipId: worker.id, lens: 'hr' });
    if (view.status !== 'supported') throw new Error('Brazilian vacation rules not available');
    const lot = view.lots.find(item => item.sequence === 2)!;
    const grant = await programVacation(w.t.ctx, { relationshipId: worker.id, lotId: lot.id,
      periods: [{ startsOn: day('2027-01-11'), endsOn: day('2027-02-09') }],
    });
    expect(grant.state).toBe('confirmed');
    await settleTimeOff(w);
    const runs = (await runBoard(w.t.ctx, { legalEntityId: w.brazil })).filter(run => run.runKind === 'vacation');
    expect(runs).toEqual([expect.objectContaining({ relationshipId: worker.id, paymentDate: '2027-01-09' })]);
    const retry = await requestIndividualRun(w.t.ctx, { kind: 'vacation', relationshipId: worker.id, triggeringFact: grant.id });
    expect(retry.id).toBe(runs[0]!.id);
  });

  it('requests one Individual Run per grant or notice and puts pack quantities on its Input Set', async () => {
    const { w, worker } = await brazil();
    const undo = registerIndividualRunFacts({
      vacationGrant: async () => ({ startsOn: day('2026-11-20'), days: 20, soldDays: 10, lateDays: 0, thirteenthAdvance: true }),
      noticeFacts: async () => ({ modality: 'resignation', officialCode: '07', lastDayWorked: day('2026-11-20'), terminationDate: day('2026-11-20'),
        projectedEnd: day('2026-11-20'), noticeDays: 30, noticeRegime: 'worked', balanceDays: 20,
        service: [{ from: day('2026-01-05'), to: day('2026-11-20') }], excluded: [],
      }),
    });
    try {
      for (const kind of ['vacation', 'termination'] as const) {
        const input = { kind, relationshipId: worker.relationshipId, triggeringFact: newId() };
        const run = await requestIndividualRun(w.analyst.ctx, input);
        expect(await requestIndividualRun(w.analyst.ctx, input)).toMatchObject({ id: run.id });
        expect(run).toMatchObject({ relationshipId: worker.relationshipId, runKind: kind,
          paymentDate: kind === 'vacation' ? '2026-11-18' : '2026-11-30',
        });
        await refreshInputs(w.analyst.ctx, { runId: run.id });
        expect((await runPerson(w.analyst.ctx, { runId: run.id, relationshipId: worker.relationshipId })).facts).toContainEqual(expect.objectContaining({ factType: `individual.${kind}` }));
      }
    }
    finally {
      undo();
    }
  });

  it('has the pack\'s Run Kinds and its statutory payment deadline, and cannot be submitted with an element not classified', async () => {
    const { w, br, schedule } = await brazil();
    expect((await runKinds(w.t.ctx, { legalEntityId: br })).map(kind => kind.code)).toEqual(expect.arrayContaining(['regular', 'thirteenth_first', 'vacation', 'termination']));
    const run = await openRun(w.analyst.ctx, { legalEntityId: br, payScheduleId: schedule, periodDate: day('2026-10-15'), runKind: 'regular' });
    // The fifth business day after the period, on the labour calendar: November 2 is a holiday.
    expect(run).toMatchObject({ paymentDeadlineStatus: 'known', paymentDeadline: expect.stringMatching(/^2026-11-0\d$/) });
    const thirteenth = await openRun(w.analyst.ctx, { legalEntityId: br, payScheduleId: schedule, periodDate: day('2026-11-15'), runKind: 'thirteenth_first' });
    expect(thirteenth).toMatchObject({ paymentDeadlineStatus: 'unconfirmed', paymentDeadline: null, paymentDate: '2026-11-30' });
    await refreshInputs(w.analyst.ctx, { runId: thirteenth.id });
    expect((await runPerson(w.analyst.ctx, { runId: thirteenth.id, relationshipId: (await inputSet(w.analyst.ctx, { runId: thirteenth.id })).people[0]!.relationshipId })).facts)
      .toContainEqual(expect.objectContaining({ factType: 'time_off.thirteenth', quantity: '11' }));
    await refreshInputs(w.analyst.ctx, { runId: run.id });
    const base = await elementByCode(w.t.ctx, 'base_salary');
    const findings = await runFindings(w.analyst.ctx, { runId: run.id });
    expect(findings.findings).toEqual(expect.arrayContaining([expect.objectContaining({ key: `payroll.classification_not_approved:${base!.id}`, blocking: true, waivable: false })]));
    await expect(waiveFinding(w.approver.ctx, { runId: run.id, findingKey: `payroll.classification_not_approved:${base!.id}`, reason: 'Aprovo a classificação depois.' }))
      .rejects.toMatchObject({ details: { rule: 'finding_not_waivable' } });
    await expect(submitRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version }))
      .rejects.toMatchObject({ details: { rule: 'blocking_findings' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/payroll/runs/[runId]/inputs',
  route: inputsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    realPeople(t);
    await hire(t, legalEntityId!);
    const schedule = (await paySchedules(t.ctx, { legalEntityId: legalEntityId! })).find(item => item.isDefault)!.id;
    const run = await openRun(t.ctx, { legalEntityId: legalEntityId!, payScheduleId: schedule, periodDate: day('2026-10-15'), runKind: 'regular' });
    await refreshInputs(t.ctx, { runId: run.id });
    return { method: 'GET', params: { runId: run.id } };
  },
  population: {
    capability: 'huvela.payroll.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      realPeople(t);
      const placed = await hire(t, subject.legalEntityId);
      await installStarterElements(t.ctx, { legalEntityId: subject.legalEntityId });
      const schedule = (await paySchedules(t.ctx, { legalEntityId: subject.legalEntityId })).find(item => item.isDefault)!.id;
      const run = await openRun(t.ctx, { legalEntityId: subject.legalEntityId, payScheduleId: schedule, periodDate: day('2026-10-15'), runKind: 'regular' });
      await refreshInputs(t.ctx, { runId: run.id });
      return { request: { method: 'GET', params: { runId: run.id } }, markers: [placed.relationshipId] };
    },
  },
  dataClasses: {
    capability: 'huvela.payroll.view',
    classes: ['payroll_financial'],
    fields: ['amount', 'referenceAmount'],
    arrange: async (t, subject) => {
      realPeople(t);
      await hire(t, subject.legalEntityId);
      await installStarterElements(t.ctx, { legalEntityId: subject.legalEntityId });
      const schedule = (await paySchedules(t.ctx, { legalEntityId: subject.legalEntityId })).find(item => item.isDefault)!.id;
      const run = await openRun(t.ctx, { legalEntityId: subject.legalEntityId, payScheduleId: schedule, periodDate: day('2026-10-15'), runKind: 'regular' });
      await refreshInputs(t.ctx, { runId: run.id });
      return { request: { method: 'GET', params: { runId: run.id } } };
    },
  },
});
