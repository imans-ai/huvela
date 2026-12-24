/**
 * Payroll statements (level 1) through the `payroll` entry point: a dispatched run receives the
 * processor's statement files; each file is proposed by the Registration Number in its name or
 * quarantined; files are confirmed, assigned by hand, quarantined or dismissed; population
 * variances are decided; the result is accepted; statements are withheld, published as Documents
 * issued for each Person and superseded with a reason; payment evidence is recorded; a worker reads
 * "My statements" through a logged Read Link and asks a question payroll answers; the run closes.
 * Typed refusals, audit events and the access cases (a worker reads only their own published
 * statements, an unpublished one is never visible to its Person, every open is logged) are declared
 * beside them.
 *
 * Hires go through the `people` entry point with the test placement and base pay; the fake people
 * port answers with the `people` area's own adapter.
 */
import { and, eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { confirmRelationship, createPerson, draftRelationship, facts, peoplePortAdapter } from '../../../server/areas/people';
import { PAYROLL_APPROVER_PROFILE, installStarterElements, payElements, paySchedules, planAdhesionReference, revokeAuthorisation } from '../../../server/areas/pay';
import { contributionSnapshots, publishPlanVersion, offerFor, requestEnrolment, savePlan } from '../../../server/areas/benefits';
import {
  type RunView, acceptResult, actuals, answerStatementQuestion, askStatementQuestion, closeRun, closeStatementQuestion, confirmStatementMatch, decideVariance,
  heldFile, myStatement, myStatements, openMyStatement, openRun, publishStatements, receiveResult, recordDispatch, recordPayment, refreshInputs, runDetail,
  decideLateInput, lateInputs, resultSheet, runPackages, runPerson, runResults, runStatements, saveEngagement, saveInputMapping, saveProcessorCodes, statementQuestions, submitRun, waiveEvidence, withholdStatement,
} from '../../../server/areas/payroll';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { privacy } from '../../../server/areas/payroll/privacy';
import { capabilityRegistrations, grantAccess, listProfiles } from '../../../server/kernel/access';
import { privacyDeclarations } from '../../../server/composition';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { decideCase } from '../../../server/kernel/approvals';
import { accessLog } from '../../../server/kernel/audit/schema';
import { acceptDocument, documentsOf, getDocument, myDocuments, requestAcceptance, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, startRun, validateRun } from '../../../server/kernel/import';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { checkMetricFixtures, definition, evaluate, registerFactSource } from '../../../server/kernel/analytics';
import myStatementsRoute from '../../../server/api/huvela/ui/payroll/me/statements.get';
import runStatementsRoute from '../../../server/api/huvela/ui/payroll/runs/[runId]/statements.get';
import runResultsRoute from '../../../server/api/huvela/ui/payroll/runs/[runId]/results.get';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, grantFor, linkFor, testLegalEntities } from '../../support';
import { placementFacts } from '../people/placement';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage'];
const PAYROLL = [
  'huvela.payroll.view', 'huvela.payroll.prepare', 'huvela.payroll.exchange', 'huvela.payroll.publish', 'huvela.payroll.waive', 'huvela.pay.view', 'huvela.payroll_financial.read',
  'huvela.documents.view', 'huvela.documents.manage',
] as const;
const DECIDE = ['huvela.approvals.decide', 'huvela.payroll.view', 'huvela.payroll.approve', 'huvela.payroll.waive', 'huvela.payroll.reopen', 'huvela.pay.view', 'huvela.payroll_financial.read'] as const;
const WORKER = ['huvela.self.use', 'huvela.payroll.view_own', 'huvela.payroll.ask'] as const;

beforeAll(() => {
  registerProcessingDeclarations(privacyDeclarations);
  registerDefaults('access', accessDefaults);
  registerDefaults('payroll', payrollDefaults);
  registerDefaults('documents', documentDefaults);
});

let names = 0;

/** A minimal PDF whose bytes differ by `text`; nothing reads its pages. */
const pdf = (text: string): string => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`, 'latin1').toString('base64');

function realPeople(t: TestContext): void {
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
}

interface Hired {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly registrationNumber: string;
}

async function hire(t: TestContext, legalEntityId: Id, start = '2026-01-05'): Promise<Hired> {
  names += 1;
  const created = await createPerson(t.ctx, { civilIdentity: { legalName: `Vera Nunes ${names}`, givenNames: 'Vera', familyNames: `Nunes ${names}`, birthDate: day('1988-03-12') } });
  const drafted = await draftRelationship(t.ctx, {
    personId: created.id,
    legalEntityId,
    kind: 'employee',
    start: day(start),
    contractTerms: {},
    facts: await placementFacts(t, legalEntityId, {}),
  });
  expect(drafted.findings, JSON.stringify(drafted.findings)).toEqual([]);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  const view = await facts(t.ctx, { relationshipId: drafted.relationship.id, date: day(start), groups: [] });
  return { relationshipId: drafted.relationship.id, personId: created.id, registrationNumber: view.registrationNumber ?? '' };
}

let approvers = 0;

/** A payroll approver over the Legal Entity who prepares nothing (in place before a run is submitted). */
async function approverFor(t: TestContext, legalEntityId: Id): Promise<TestContext> {
  approvers += 1;
  const approver = await t.asUser({ id: `approver-${approvers}`, name: 'Approver' }, { permissions: [...DECIDE] });
  await linkFor(t, approver, (await hire(t, (await testLegalEntities(t, 1))[0]!)).personId);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === PAYROLL_APPROVER_PROFILE)!;
  await grantAccess(admin.ctx, { userId: approver.session.user.id, profileId: profile.id, legalEntityIds: [legalEntityId], justification: 'Test', reason: 'Test' });
  return approver;
}

async function approve(approver: TestContext, caseId: Id): Promise<void> {
  expect((await decideCase(approver.ctx, { caseId, outcome: 'approved' })).state).toBe('approved');
}

async function user(t: TestContext, id: string, permissions: readonly string[], personId: Id | null = null): Promise<TestContext> {
  const someone = await t.asUser({ id, name: id }, { permissions: permissions as `${string}.${string}.${string}`[] });
  if (personId) await linkFor(t, someone, personId);
  return someone;
}

interface World {
  readonly t: TestContext;
  readonly pt: Id;
  readonly other: Id;
  readonly schedule: Id;
  readonly ana: Hired;
  readonly bia: Hired;
  /** Payroll over `pt`, with the documents codes publishing needs. */
  readonly analyst: TestContext;
  /** Ana, signed in, with her own codes only. */
  readonly anaUser: TestContext;
  readonly biaUser: TestContext;
}

async function world(existing?: TestContext, entities?: readonly [Id, Id]): Promise<World> {
  const t = existing ?? await createTestContext({ permissions: 'all' });
  realPeople(t);
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [...PEOPLE, ...PAYROLL] });
  const [pt, other] = entities ?? await testLegalEntities(t, 2);
  const ana = await hire(t, pt!);
  const bia = await hire(t, pt!);
  await installStarterElements(t.ctx, { legalEntityId: pt! });
  const schedule = (await paySchedules(t.ctx, { legalEntityId: pt! })).find(item => item.isDefault)!.id;
  const engagement = await saveEngagement(t.ctx, { legalEntityId: pt!, kind: 'external', processorName: 'Gabinete Teste', validFrom: day('2025-01-01') });
  await saveProcessorCodes(t.ctx, { engagementId: engagement.id, validFrom: day('2025-01-01'), codes: (await payElements(t.ctx, {})).map((element, index) => ({ elementId: element.id, code: String(100 + index) })) });
  const analyst = await user(t, 'analyst', [...PAYROLL], (await hire(t, other!)).personId);
  await grantFor(t, analyst, { capabilities: [...PAYROLL], legalEntityIds: [pt!] });
  const anaUser = await user(t, 'ana', [...WORKER, 'huvela.benefits.self', 'huvela.payroll_financial.read'], ana.personId);
  const biaUser = await user(t, 'bia', WORKER, bia.personId);
  return { t, pt: pt!, other: other!, schedule, ana, bia, analyst, anaUser, biaUser };
}

/** October's run of `pt`, collected, approved and handed to the office. */
async function handedOff(w: World): Promise<RunView> {
  const run = await openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-11-15'), runKind: 'regular' });
  await refreshInputs(w.analyst.ctx, { runId: run.id });
  const approver = await approverFor(w.t, w.pt);
  const submitted = await submitRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version });
  await approve(approver, submitted.approvalCaseId!);
  await runDue(w.t.ctx);
  return recordDispatch(w.analyst.ctx, { runId: run.id, channel: 'download', recipient: 'Gabinete Teste' });
}

const fileFor = (who: Hired, tag = 'v1') => ({ name: `holerite_${who.registrationNumber}_2026-11.pdf`, content: pdf(`${who.registrationNumber} ${tag}`) });

async function openVersion(w: World, runId: Id) {
  const [version] = await runResults(w.analyst.ctx, { runId });
  if (!version) throw new Error('No result version');
  return version;
}

/** Receives one file per person, confirms both proposals and accepts. */
async function accepted(w: World): Promise<RunView> {
  const run = await handedOff(w);
  await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana), fileFor(w.bia)], onBehalfOf: 'Gabinete Teste' });
  for (const match of (await openVersion(w, run.id)).matches) {
    await confirmStatementMatch(w.analyst.ctx, { matchId: match.id, action: 'confirm' }, { expectedVersion: match.version });
  }
  return acceptResult(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version });
}

async function published(w: World): Promise<RunView> {
  const run = await accepted(w);
  return publishStatements(w.analyst.ctx, { runId: run.id }, { expectedVersion: run.version });
}

const actionsOn = async (t: TestContext, id: Id) => (await auditEventsOf(t)).filter(event => event.subject.id === id).map(event => event.action);

describe('structured processor results', () => {
  it.each(['protected', 'health_clinical', 'whistleblowing_identity', 'disciplinary', 'talent'] as const)(
    'refuses a cost Fact Source declaring %s', (dataClass) => {
      expect(() => registerFactSource({
        code: 'payroll.refused_cost_facts', version: 1, grain: 'period', subject: 'relationship',
        columns: {
          relationship: { role: 'key', type: 'id', dataClass: 'employment' },
          from: { role: 'from', type: 'date', dataClass: 'employment' },
          to: { role: 'to', type: 'date', dataClass: 'employment' },
          amount: { role: 'quantity', type: 'decimal', dataClass },
        },
        closedThrough: async () => null, coverage: async () => ({ completeSince: null }),
        supportsAsKnownAt: false, excludesKey: null, restricted: 'excluded', rows: async () => [],
      })).toThrow(/never enters analytics/);
    },
  );
  it('previews unknown codes, commits one result, and serves only accepted actuals', async () => {
    const w = await world();
    const run = await handedOff(w);
    const { packages: [pkg] } = await runPackages(w.t.ctx, { runId: run.id });
    const elementIndex = (await payElements(w.t.ctx, {})).findIndex(element => element.kind === 'earning');
    const code = String(100 + elementIndex);
    const importReturn = async (processorCode: string) => {
      const csv = ['package_id,row_number,legal_entity_id,registration_number,processor_code,amount,currency',
        `${pkg!.id},1,${w.pt},${w.ana.registrationNumber},${processorCode},42.75,EUR`,
        `${pkg!.id},2,${w.pt},${w.bia.registrationNumber},${code},63.50,EUR`].join('\n');
      const started = await startRun(w.t.ctx, { files: [{ name: `${resultSheet.code}.csv`, content: Buffer.from(csv).toString('base64') }], mode: 'changes', cutoverDate: day('2026-11-30') });
      await validateRun(w.t.ctx, { runId: started.id });
      await w.t.jobs.run({ name: VALIDATE_JOB });
      return getRun(w.t.ctx, { runId: started.id });
    };
    const bad = await importReturn('unknown');
    expect(JSON.stringify(await previewRun(w.t.ctx, { runId: bad.id }))).toContain('result_code_mapping');
    expect(await runResults(w.analyst.ctx, { runId: run.id })).toEqual([]);
    const staged = await importReturn(code);
    await commitRun(w.t.ctx, { runId: staged.id }, { expectedVersion: staged.version });
    await w.t.jobs.run({ name: COMMIT_JOB });
    expect((await getRun(w.t.ctx, { runId: staged.id })).state).toBe('committed');
    const [version] = await runResults(w.analyst.ctx, { runId: run.id });
    expect(version).toMatchObject({ level: 2, amountComparison: 'structured' });
    const scope = { legalEntityId: w.pt, relationshipId: w.ana.relationshipId };
    await grantFor(w.t, w.t, { capabilities: ['huvela.insights.view', 'huvela.payroll.view'] });
    const metric = 'payroll.actual_payroll_cost';
    const query = { metric, scope: { kind: 'legal_entity', id: w.pt }, period: { from: run.periodFrom, to: run.periodTo }, granularity: 'month' } as const;
    expect(await definition(w.t.ctx, { metric })).toMatchObject({ tier: 'sensitive', capability: 'huvela.payroll.view', drill: null });
    await expect(evaluate(w.t.ctx, query)).rejects.toMatchObject({ code: 'unsupported', i18nKey: 'huvela.payroll.analytics.noCoverage' });
    expect(await actuals(w.analyst.ctx, { scope, period: run.periodKey })).toEqual({ state: 'unsupported' });
    for (const row of version!.variances) await decideVariance(w.analyst.ctx,
      { varianceId: row.id, resolution: 'accepted_from_processor', reason: 'Reviewed with the office' }, { expectedVersion: row.version });
    await acceptResult(w.analyst.ctx, { runId: run.id });
    const result = await evaluate(w.t.ctx, { ...query, dimensions: ['component'] });
    expect(result.cells).toContainEqual(expect.objectContaining({ coordinates: { component: 'earning' }, state: 'value', value: 106.25 }));
    expect(result.explanation.sources[0]?.coverageNotes).toContain('huvela.payroll.analytics.coverage');
    await expect(evaluate(w.t.ctx, { ...query, dimensions: ['person'] })).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await checkMetricFixtures(w.t.ctx, { on: run.periodFrom, metrics: [metric] })).toEqual([
      { metric, version: 1, expected: 106.25, actual: 106.25, matches: true },
    ]);
    expect(await actuals(w.analyst.ctx, { scope, period: run.periodKey })).toMatchObject({ state: 'available', byClass: { earning: [{ relationshipId: w.ana.relationshipId, amount: '42.75' }] } });
    expect(await actuals(w.analyst.ctx, { scope: { ...scope, elementClass: 'deduction' }, period: run.periodKey })).toEqual({ state: 'available', byClass: {} });
    const unclassifiedViewer = await user(w.t, 'unclassified', ['huvela.payroll.view']);
    await grantFor(w.t, unclassifiedViewer, { capabilities: ['huvela.payroll.view'], legalEntityIds: [w.pt], dataClasses: ['employment'] });
    expect(await actuals(unclassifiedViewer.ctx, { scope, period: run.periodKey })).toEqual({ state: 'unsupported' });
    expect(await actionsOn(w.t, version!.id)).toEqual(expect.arrayContaining(['payroll.payroll_result.received', 'payroll.payroll_variance.decided', 'payroll.payroll_result.accepted']));
  }, 120_000);

  it('keeps a returned deduction without authority out of accepted actuals', async () => {
    const w = await world();
    const run = await handedOff(w);
    const { packages: [pkg] } = await runPackages(w.t.ctx, { runId: run.id });
    const elementIndex = (await payElements(w.t.ctx, {})).findIndex(element => element.kind === 'deduction');
    await receiveResult(w.t.ctx, { runId: run.id, structured: { packageId: pkg!.id, lines: [{ legalEntityId: w.pt,
      registrationNumber: w.ana.registrationNumber, processorCode: String(100 + elementIndex), amount: '9.99', currency: 'EUR' }] } });
    const [result] = await runResults(w.t.ctx, { runId: run.id });
    const variance = result?.variances.find(row => row.comparison?.issue === 'deduction_without_authorisation');
    expect(variance?.mustReplace).toBe(true);
    await expect(decideVariance(w.t.ctx, { varianceId: variance!.id, resolution: 'accepted_from_processor', reason: 'Reviewed' }))
      .rejects.toMatchObject({ details: { rule: 'result_replacement_required' } });
    expect((await openVersion(w, run.id)).variances.some(row => row.id === variance!.id)).toBe(false);
    await expect(acceptResult(w.t.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'variances_open' } });
  });

  it('reconciles a reviewed refund after authority changes and rejects a replacement deduction', async () => {
    const w = await world();
    await grantFor(w.t, w.t, { capabilities: ['huvela.benefits.view', 'huvela.pay.manage', 'huvela.payroll.prepare'], dataClasses: ['payroll_financial', 'payroll_restricted'] });
    const self = w.anaUser;
    const from = day('2026-11-01');
    const plan = await savePlan(w.t.ctx, { name: 'Fictional health', kind: 'health', delivery: 'provider' });
    const version = await publishPlanVersion(w.t.ctx, { planId: plan.id, legalEntityId: w.pt, from, source: 'policy', mode: 'self_service',
      currency: 'EUR', counting: 'fixed_monthly', options: [{ code: 'standard', name: 'Standard', employer: '22', employee: '5' }] });
    const [offer] = await offerFor(self.ctx, { relationshipId: w.ana.relationshipId, date: from, self: true });
    const document = await storeDocument(w.t.ctx, { type: 'other', relationshipId: w.ana.relationshipId, dataClass: 'employment', title: 'Plan adhesion',
      file: { name: 'adhesion.pdf', content: pdf('Fictional plan adhesion') } });
    const request = await requestAcceptance(w.t.ctx, { documentId: document.id, personId: w.ana.personId, level: 'simple_signature',
      agreedValue: planAdhesionReference({ relationshipId: w.ana.relationshipId, validFrom: from, planVersionId: version.id, option: 'standard', amount: '5', currency: 'EUR' }) });
    const signed = await acceptDocument(self.ctx, { requestId: request.id, contentHash: request.contentHash, confirmed: true }, { expectedVersion: request.version });
    const enrolment = await requestEnrolment(self.ctx, { relationshipId: w.ana.relationshipId, date: from, planId: plan.id, option: 'standard',
      channel: 'self', quoteToken: offer!.quoteToken, acceptanceId: signed.acceptance!.id });
    const elements = await payElements(w.t.ctx, {});
    const deduction = elements.findIndex(element => element.code === 'other_deduction');
    await saveInputMapping(w.t.ctx, { legalEntityId: w.pt, factType: 'benefits.employee_contribution', qualifier: plan.id, elementId: elements[deduction]!.id });
    const run = await handedOff(w);
    const [snapshot] = await contributionSnapshots(w.t.ctx, { enrolmentId: enrolment.id });
    expect(snapshot?.amount).toBe('5');
    const packageId = async (runId: Id) => (await runPackages(w.t.ctx, { runId })).packages[0]!.id;
    const line = { legalEntityId: w.pt, registrationNumber: w.ana.registrationNumber, processorCode: String(100 + deduction),
      amount: '5', currency: 'EUR', from, to: run.periodTo };
    const earning = { legalEntityId: w.pt, registrationNumber: w.bia.registrationNumber, processorCode: String(100 + elements.findIndex(element => element.kind === 'earning')),
      amount: '50', currency: 'EUR' };
    await receiveResult(w.t.ctx, { runId: run.id, files: [fileFor(w.ana), fileFor(w.bia)], structured: { packageId: await packageId(run.id), lines: [line, earning] } });
    const [result] = await runResults(w.t.ctx, { runId: run.id });
    for (const row of result!.variances) await decideVariance(w.t.ctx, { varianceId: row.id, resolution: 'accepted_from_processor', reason: 'Reviewed earning' });
    for (const match of result!.matches) await confirmStatementMatch(w.t.ctx, { matchId: match.id, action: 'confirm' }, { expectedVersion: match.version });
    await acceptResult(w.t.ctx, { runId: run.id });
    await publishStatements(w.t.ctx, { runId: run.id });
    await recordPayment(w.t.ctx, { runId: run.id, paidOn: day('2026-12-04'), confirmsAll: true, note: 'Fictional bank remittance.' });
    await closeRun(w.t.ctx, { runId: run.id });
    await revokeAuthorisation(w.t.ctx, { authorisationId: enrolment.authorisationId!, from, reason: 'Fictional withdrawal' }, { expectedVersion: 1 });
    const change = (await lateInputs(w.t.ctx, { runId: run.id })).find(row => row.relationshipId === w.ana.relationshipId)!;
    const next = await openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-12-01'), runKind: 'regular' });
    const approver = await approverFor(w.t, w.pt);
    const decision = { runId: run.id, ...change, disposition: 'difference_on', targetRunId: next.id, reason: 'Reviewed after withdrawal' } as const;
    await expect(decideLateInput(approver.ctx, { ...decision, benefitDifference: { snapshotId: snapshot!.id, amount: '1' } }))
      .rejects.toMatchObject({ details: { rule: 'benefit_difference_evidence' } });
    await decideLateInput(approver.ctx, { ...decision, benefitDifference: { snapshotId: snapshot!.id, amount: '-5' } });
    await refreshInputs(w.analyst.ctx, { runId: next.id });
    expect((await runPerson(w.t.ctx, { runId: next.id, relationshipId: w.ana.relationshipId })).lines)
      .toContainEqual(expect.objectContaining({ amount: '-5.0000', originPeriod: run.periodKey }));
    const submitted = await submitRun(w.analyst.ctx, { runId: next.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: next.id })).version });
    await approve(approver, submitted.approvalCaseId!);
    await runDue(w.t.ctx);
    await recordDispatch(w.analyst.ctx, { runId: next.id, channel: 'outside', recipient: 'Gabinete Teste' });
    const returnDifference = (amount: string) => receiveResult(w.t.ctx, { runId: next.id, structured: { packageId: nextPackageId,
      lines: [{ ...line, amount, originPeriod: run.periodKey }, earning] } });
    const nextPackageId = await packageId(next.id);
    await returnDifference('5');
    expect((await runResults(w.t.ctx, { runId: next.id }))[0]?.variances).toContainEqual(expect.objectContaining({ kind: 'amount_differs', mustReplace: true }));
    await returnDifference('-5');
    expect((await runResults(w.t.ctx, { runId: next.id }))[0]?.variances.some(row => row.mustReplace)).toBe(false);
  }, 120_000);
});

async function arrangeResultRead(t: TestContext, entities?: readonly [Id, Id]) {
  const w = await world(t, entities);
  const run = await handedOff(w);
  const { packages: [pkg] } = await runPackages(t.ctx, { runId: run.id });
  const index = (await payElements(t.ctx, {})).findIndex(element => element.kind === 'deduction');
  await receiveResult(t.ctx, { runId: run.id, structured: { packageId: pkg!.id, lines: [{ legalEntityId: w.pt,
    registrationNumber: w.ana.registrationNumber, processorCode: String(100 + index), amount: '731.65', currency: 'EUR' }] } });
  return { method: 'GET' as const, params: { runId: run.id } };
}

describeAccessCases({
  name: 'GET /api/huvela/ui/payroll/runs/[runId]/results (structured variances)',
  route: runResultsRoute,
  arrange: arrangeResultRead,
  population: {
    capability: 'huvela.payroll.view', expect: 'absent',
    arrange: async (t, subject) => ({ request: await arrangeResultRead(t, [subject.legalEntityId, subject.otherLegalEntityId]), markers: ['731.65'] }),
  },
  dataClasses: {
    capability: 'huvela.payroll.view', classes: ['payroll_restricted'], fields: ['issue'],
    arrange: async (t, subject) => ({ request: await arrangeResultRead(t, [subject.legalEntityId, subject.otherLegalEntityId]) }),
  },
});

describe('receiving a result and the matching queue', () => {
  it('proposes each file by the Registration Number in its name and quarantines a file that names nobody', async () => {
    const w = await world();
    const run = await handedOff(w);
    const received = await receiveResult(w.analyst.ctx, {
      runId: run.id,
      files: [fileFor(w.ana), { name: 'folha-outubro-pagina-7.pdf', content: pdf('bulk') }],
      onBehalfOf: 'Gabinete Teste',
    });
    expect(received).toMatchObject({ number: 1, proposed: 1, quarantined: 1 });
    expect(await runDetail(w.analyst.ctx, { runId: run.id })).toMatchObject({ state: 'result_received', resultReceivedAt: expect.any(String) });
    const version = await openVersion(w, run.id);
    expect(version).toMatchObject({ state: 'received', level: 1, onBehalfOf: 'Gabinete Teste', amountComparison: 'unavailable' });
    expect(version.matches).toEqual(expect.arrayContaining([
      expect.objectContaining({ state: 'proposed', relationshipId: w.ana.relationshipId, kind: 'payslip', basis: { rule: 'registration_number_in_file_name', registrationNumber: w.ana.registrationNumber } }),
      expect.objectContaining({ state: 'quarantined', relationshipId: null, reason: 'no_match' }),
    ]));
    // Bia has no file: a missing variance; and nothing is confirmed yet.
    expect(version.variances).toEqual([expect.objectContaining({ kind: 'missing', relationshipId: w.bia.relationshipId, resolution: null })]);
    expect(version.blockers).toEqual(['quarantine_pending', 'matches_unconfirmed', 'variances_open']);
    expect(await actionsOn(w.t, received.resultVersionId)).toContain('payroll.payroll_result.received');
  });

  it('refuses a run that was not handed off, a file that is not a PDF and an empty upload', async () => {
    const w = await world();
    const open = await openRun(w.analyst.ctx, { legalEntityId: w.pt, payScheduleId: w.schedule, periodDate: day('2026-11-15'), runKind: 'regular' });
    await expect(receiveResult(w.analyst.ctx, { runId: open.id, files: [fileFor(w.ana)] })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'run_state' } });
    await cancelBeforeHandOff(w, open.id);
    const run = await handedOff(w);
    await expect(receiveResult(w.analyst.ctx, { runId: run.id, files: [{ name: 'a.pdf', content: Buffer.from('not a pdf').toString('base64') }] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'file_type' } });
    await expect(receiveResult(w.analyst.ctx, { runId: run.id, files: [] })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'files' } });
  });

  it('assigns a quarantined file by hand, dismisses another with a reason and clears its bytes', async () => {
    const w = await world();
    const run = await handedOff(w);
    await receiveResult(w.analyst.ctx, {
      runId: run.id,
      files: [fileFor(w.ana), { name: 'sem-matricula.pdf', content: pdf('bia') }, { name: 'capa.pdf', content: pdf('cover') }],
    });
    const version = await openVersion(w, run.id);
    const unnamed = version.matches.find(item => item.fileName === 'sem-matricula.pdf')!;
    const cover = version.matches.find(item => item.fileName === 'capa.pdf')!;
    const proposal = version.matches.find(item => item.state === 'proposed')!;
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: unnamed.id, action: 'confirm' })).rejects.toMatchObject({ details: { rule: 'nothing_to_confirm' } });
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: unnamed.id, action: 'assign', relationshipId: w.ana.relationshipId }))
      .resolves.toMatchObject({ state: 'confirmed' });
    // Ana already has a confirmed payslip in this version.
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: proposal.id, action: 'confirm' })).rejects.toMatchObject({ details: { rule: 'statement_already_matched' } });
    await confirmStatementMatch(w.analyst.ctx, { matchId: proposal.id, action: 'quarantine' });
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: proposal.id, action: 'assign', relationshipId: w.bia.relationshipId })).resolves.toMatchObject({ state: 'confirmed' });
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: cover.id, action: 'dismiss' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await confirmStatementMatch(w.analyst.ctx, { matchId: cover.id, action: 'dismiss', reason: 'Capa do lote, não é um holerite.' }, { expectedVersion: cover.version });
    await expect(heldFile(w.analyst.ctx, { matchId: cover.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await heldFile(w.analyst.ctx, { matchId: unnamed.id })).content).toBe(pdf('bia'));
    const after = await openVersion(w, run.id);
    expect(after.matches.find(item => item.id === cover.id)).toMatchObject({ state: 'dismissed', cleared: true });
    expect(after.variances).toEqual([]);
    expect(after.blockers).toEqual([]);
    expect(await actionsOn(w.t, cover.id)).toContain('payroll.payroll_statement_match.dismissed');
    expect(await actionsOn(w.t, unnamed.id)).toEqual(expect.arrayContaining(['payroll.payroll_statement_match.confirmed', 'payroll.payroll_result_file.read']));
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: cover.id, action: 'quarantine' })).rejects.toMatchObject({ details: { rule: 'match_decided' } });
  });

  it('refuses to assign a relationship of another Legal Entity and a stale version', async () => {
    const w = await world();
    const run = await handedOff(w);
    await receiveResult(w.analyst.ctx, { runId: run.id, files: [{ name: 'x.pdf', content: pdf('x') }] });
    const [match] = (await openVersion(w, run.id)).matches;
    const elsewhere = await hire(w.t, w.other);
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: match!.id, action: 'assign', relationshipId: elsewhere.relationshipId }))
      .rejects.toMatchObject({ details: { rule: 'relationship_other_entity' } });
    await expect(confirmStatementMatch(w.analyst.ctx, { matchId: match!.id, action: 'quarantine' }, { expectedVersion: match!.version + 1 })).rejects.toMatchObject({ code: 'version_conflict' });
  });

  it('supersedes a version still open when a new upload arrives', async () => {
    const w = await world();
    const run = await handedOff(w);
    const first = await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana)] });
    const second = await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana), fileFor(w.bia)] });
    expect(second.number).toBe(2);
    const versions = await runResults(w.analyst.ctx, { runId: run.id });
    expect(versions.map(item => [item.number, item.state])).toEqual([[2, 'received'], [1, 'superseded']]);
    expect(versions[1]!.matches.every(item => item.cleared)).toBe(true);
    expect(await actionsOn(w.t, first.resultVersionId)).toContain('payroll.payroll_result.superseded');
  });
});

describe('variances and acceptance', () => {
  it('accepts a missing statement from the processor with a reason, or blocks while one is sent back', async () => {
    const w = await world();
    const run = await handedOff(w);
    await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana)] });
    const version = await openVersion(w, run.id);
    await confirmStatementMatch(w.analyst.ctx, { matchId: version.matches[0]!.id, action: 'confirm' });
    const variance = (await openVersion(w, run.id)).variances[0]!;
    await expect(acceptResult(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'variances_open' } });
    await expect(decideVariance(w.analyst.ctx, { varianceId: variance.id, resolution: 'sent_back', reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await decideVariance(w.analyst.ctx, { varianceId: variance.id, resolution: 'sent_back', reason: 'Faltou o holerite da Bia.' }, { expectedVersion: variance.version });
    await expect(acceptResult(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'variances_sent_back' } });
    const again = (await openVersion(w, run.id)).variances[0]!;
    await decideVariance(w.analyst.ctx, { varianceId: again.id, resolution: 'accepted_from_processor', reason: 'Afastada no mês inteiro; sem holerite.' });
    const done = await acceptResult(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version });
    expect(done).toMatchObject({ state: 'result_accepted', resultAcceptedAt: expect.any(String), publication: 'not_started' });
    expect(await actionsOn(w.t, version.id)).toEqual(expect.arrayContaining(['payroll.payroll_variance.decided', 'payroll.payroll_result.accepted']));
    const statements = await runStatements(w.analyst.ctx, { runId: run.id });
    expect(statements.statements).toEqual([expect.objectContaining({ relationshipId: w.ana.relationshipId, kind: 'payslip', state: 'ready' })]);
    await expect(decideVariance(w.analyst.ctx, { varianceId: again.id, resolution: 'sent_back', reason: 'Tarde demais.' })).rejects.toMatchObject({ details: { rule: 'result_not_open' } });
  });

  it('refuses acceptance while a file is quarantined or a proposal unconfirmed', async () => {
    const w = await world();
    const run = await handedOff(w);
    await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana), fileFor(w.bia), { name: 'avulso.pdf', content: pdf('loose') }] });
    await expect(acceptResult(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'quarantine_pending' } });
    const loose = (await openVersion(w, run.id)).matches.find(item => item.state === 'quarantined')!;
    await confirmStatementMatch(w.analyst.ctx, { matchId: loose.id, action: 'dismiss', reason: 'Página em branco.' });
    await expect(acceptResult(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'matches_unconfirmed' } });
  });
});

describe('publication', () => {
  it('publishes the ready statements as Documents issued for each Person, with a generic notice', async () => {
    const w = await world();
    const run = await accepted(w);
    const ready = (await runStatements(w.analyst.ctx, { runId: run.id })).statements;
    const done = await publishStatements(w.analyst.ctx, { runId: run.id }, { expectedVersion: run.version });
    expect(done.publication).toBe('complete');
    const rows = (await runStatements(w.analyst.ctx, { runId: run.id })).statements;
    expect(rows.map(row => row.state)).toEqual(['published', 'published']);
    const anaRow = rows.find(row => row.relationshipId === w.ana.relationshipId)!;
    expect(await actionsOn(w.t, anaRow.id)).toContain('payroll.payroll_statement.published');
    const docs = await documentsOf(w.analyst.ctx, { relationshipId: w.ana.relationshipId });
    expect(docs).toEqual([expect.objectContaining({ type: 'payslip', dataClass: 'payroll_financial', state: 'issued', subject: { kind: 'payroll_statement', id: anaRow.id } })]);
    // The held file is gone once the Document holds it.
    expect((await openVersion(w, run.id)).matches.every(item => item.cleared)).toBe(true);
    await expect(publishStatements(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'nothing_to_publish' } });
    expect(ready).toHaveLength(2);
  });

  it('needs the documents kernel\'s manage code, since each statement becomes a Document', async () => {
    const w = await world();
    const run = await accepted(w);
    const codes = PAYROLL.filter(code => !code.startsWith('huvela.documents.'));
    const publisher = await user(w.t, 'publisher', codes, (await hire(w.t, w.other)).personId);
    await grantFor(w.t, publisher, { capabilities: codes, legalEntityIds: [w.pt] });
    await expect(publishStatements(publisher.ctx, { runId: run.id })).rejects.toMatchObject({ code: expect.stringMatching(/no_access|no_permission/) });
    expect((await runStatements(w.analyst.ctx, { runId: run.id })).statements.every(row => row.state === 'ready')).toBe(true);
  });

  it('withholds one statement with a reason and publishes it later by name', async () => {
    const w = await world();
    const run = await accepted(w);
    const bia = (await runStatements(w.analyst.ctx, { runId: run.id })).statements.find(row => row.relationshipId === w.bia.relationshipId)!;
    await expect(withholdStatement(w.analyst.ctx, { statementId: bia.id, reason: ' ' })).rejects.toMatchObject({ details: { rule: 'reason_required' } });
    await withholdStatement(w.analyst.ctx, { statementId: bia.id, reason: 'Conferir o desconto do adiantamento.' }, { expectedVersion: bia.version });
    const partial = await publishStatements(w.analyst.ctx, { runId: run.id });
    expect(partial.publication).toBe('partial');
    expect((await myStatements(w.biaUser.ctx, {})).statements).toEqual([]);
    expect((await runStatements(w.analyst.ctx, { runId: run.id })).statements.find(row => row.id === bia.id)).toMatchObject({ state: 'withheld', withheldReason: 'Conferir o desconto do adiantamento.' });
    const complete = await publishStatements(w.analyst.ctx, { runId: run.id, statementIds: [bia.id] });
    expect(complete.publication).toBe('complete');
    expect(await actionsOn(w.t, bia.id)).toEqual(expect.arrayContaining(['payroll.payroll_statement.withheld', 'payroll.payroll_statement.published']));
  });

  it('supersedes a published statement with the next version of its Document and the reason the Person reads', async () => {
    const w = await world();
    const run = await published(w);
    await receiveResult(w.analyst.ctx, { runId: run.id, files: [fileFor(w.ana, 'v2'), fileFor(w.bia, 'v2')], note: 'Correção do adicional noturno.' });
    for (const match of (await openVersion(w, run.id)).matches) await confirmStatementMatch(w.analyst.ctx, { matchId: match.id, action: 'confirm' });
    await acceptResult(w.analyst.ctx, { runId: run.id }, { expectedVersion: (await runDetail(w.t.ctx, { runId: run.id })).version });
    const anaNew = (await runStatements(w.analyst.ctx, { runId: run.id })).statements.find(row => row.relationshipId === w.ana.relationshipId && row.state === 'ready')!;
    await expect(publishStatements(w.analyst.ctx, { runId: run.id, statementIds: [anaNew.id] })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'supersede_reason_required' } });
    await publishStatements(w.analyst.ctx, { runId: run.id, statementIds: [anaNew.id], supersedeReason: 'Adicional noturno corrigido pelo escritório.' });
    const mine = await myStatements(w.anaUser.ctx, {});
    expect(mine.statements.map(item => item.state).sort()).toEqual(['published', 'superseded']);
    const old = mine.statements.find(item => item.state === 'superseded')!;
    expect(old).toMatchObject({ supersededBy: anaNew.id, supersedeReason: 'Adicional noturno corrigido pelo escritório.' });
    const detail = await myStatement(w.anaUser.ctx, { id: old.id });
    expect(detail.related).toEqual([expect.objectContaining({ id: anaNew.id, state: 'published' })]);
    const [doc] = await documentsOf(w.analyst.ctx, { relationshipId: w.ana.relationshipId });
    const full = await getDocument(w.analyst.ctx, { id: doc!.id });
    expect(full.versions.map(item => item.number)).toEqual([2, 1]);
    expect(full.versions[0]).toMatchObject({ reason: 'Adicional noturno corrigido pelo escritório.' });
    // The older link still opens: the Person sees both, and which one stands.
    await expect(openMyStatement(w.anaUser.ctx, { id: old.id })).resolves.toMatchObject({ url: expect.any(String) });
  });
});

describe('payment evidence and closing', () => {
  it('closes only once publication and payment are evidenced or waived, and clears what is still held', async () => {
    const w = await world();
    const run = await accepted(w);
    await expect(closeRun(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'publication_incomplete' } });
    const bia = (await runStatements(w.analyst.ctx, { runId: run.id })).statements.find(row => row.relationshipId === w.bia.relationshipId)!;
    await withholdStatement(w.analyst.ctx, { statementId: bia.id, reason: 'Desligada antes do pagamento.' });
    await publishStatements(w.analyst.ctx, { runId: run.id });
    let current = await runDetail(w.t.ctx, { runId: run.id });
    current = await waiveEvidence(w.analyst.ctx, { runId: run.id, fact: 'publication', reason: 'Holerite da Bia entregue em mãos.' }, { expectedVersion: current.version });
    expect(current.publication).toBe('waived');
    await expect(closeRun(w.analyst.ctx, { runId: run.id })).rejects.toMatchObject({ details: { rule: 'payment_unconfirmed' } });
    await expect(recordPayment(w.analyst.ctx, { runId: run.id, paidOn: day('2026-12-04'), confirmsAll: true }, { expectedVersion: current.version - 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    current = await recordPayment(w.analyst.ctx, { runId: run.id, paidOn: day('2026-12-04'), confirmsAll: true, note: 'Remessa bancária DEMO-0001.' }, { expectedVersion: current.version });
    expect(current.payment).toBe('confirmed');
    const evidence = (await runStatements(w.analyst.ctx, { runId: run.id })).evidence;
    expect(evidence).toEqual([expect.objectContaining({ paidOn: day('2026-12-04'), scope: 'run', documentId: null })]);
    const closed = await closeRun(w.analyst.ctx, { runId: run.id }, { expectedVersion: current.version });
    expect(closed).toMatchObject({ state: 'closed', closedAt: expect.any(String) });
    expect(await actionsOn(w.t, run.id)).toEqual(expect.arrayContaining([
      'payroll.payroll_run.publication_waived', 'payroll.payroll_run.payment_recorded', 'payroll.payroll_run.closed', 'payroll.payroll_payment_evidence.recorded',
    ]));
    // Bia's withheld file was never published: closing cleared it.
    expect((await openVersion(w, run.id)).matches.every(item => item.cleared)).toBe(true);
    await expect(publishStatements(w.analyst.ctx, { runId: run.id, statementIds: [bia.id] })).rejects.toMatchObject({ details: { rule: 'run_state' } });
  });

  it('stores a payment receipt as a Document of the run', async () => {
    const w = await world();
    const run = await accepted(w);
    const paid = await recordPayment(w.analyst.ctx, { runId: run.id, paidOn: day('2026-12-04'), confirmsAll: false, file: { name: 'comprovante.pdf', content: pdf('receipt') } });
    expect(paid.payment).toBe('partial');
    const [evidence] = (await runStatements(w.analyst.ctx, { runId: run.id })).evidence;
    expect(evidence!.documentId).toEqual(expect.any(String));
    expect(await documentsOf(w.analyst.ctx, { subject: { kind: 'payroll_run', id: run.id } })).toEqual([expect.objectContaining({ type: 'payment_receipt' })]);
  });

  it('refuses to waive publication without the publish code', async () => {
    const w = await world();
    const run = await accepted(w);
    const preparer = await user(w.t, 'preparer', ['huvela.payroll.view', 'huvela.payroll.prepare']);
    await expect(waiveEvidence(preparer.ctx, { runId: run.id, fact: 'publication', reason: 'Sem holerites neste mês.' })).rejects.toMatchObject({ details: { rule: 'publication_waiver_permission' } });
  });
});

describe('My statements and questions', () => {
  it('shows the worker only their own published statements and opens one through a logged Read Link', async () => {
    const w = await world();
    const run = await accepted(w);
    // Accepted, not published: nothing reaches the Person, neither here nor in My documents.
    expect(await myStatements(w.anaUser.ctx, {})).toEqual({ linked: true, relationships: [], statements: [] });
    expect((await myDocuments(w.anaUser.ctx, {})).documents).toEqual([]);
    await publishStatements(w.analyst.ctx, { runId: run.id });
    const mine = await myStatements(w.anaUser.ctx, {});
    expect(mine.statements).toEqual([expect.objectContaining({ kind: 'payslip', periodKey: '2026-11', year: 2026, state: 'published', relationshipId: w.ana.relationshipId })]);
    expect(mine.relationships).toHaveLength(1);
    const theirs = (await myStatements(w.biaUser.ctx, {})).statements[0]!;
    await expect(myStatement(w.anaUser.ctx, { id: theirs.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(openMyStatement(w.anaUser.ctx, { id: theirs.id })).rejects.toMatchObject({ code: 'not_found' });
    const link = await openMyStatement(w.anaUser.ctx, { id: mine.statements[0]!.id });
    expect(link.url).toEqual(expect.any(String));
    const logged = await w.t.db.select().from(accessLog)
      .where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.actorId, 'ana'), eq(accessLog.access, 'download')));
    expect(logged).toEqual([expect.objectContaining({ rule: 'payroll.subject_authorizer', dataClass: 'payroll_financial', personIds: [w.ana.personId] })]);
    // My documents lists it too, through the same rule.
    expect((await myDocuments(w.anaUser.ctx, {})).documents).toEqual([expect.objectContaining({ type: 'payslip' })]);
    const unlinked = await user(w.t, 'nobody', WORKER);
    expect(await myStatements(unlinked.ctx, {})).toEqual({ linked: false, relationships: [], statements: [] });
  });

  it('lets a worker ask a question that payroll answers, and either of them close it', async () => {
    const w = await world();
    const run = await published(w);
    const statement = (await myStatements(w.anaUser.ctx, {})).statements[0]!;
    await expect(askStatementQuestion(w.anaUser.ctx, { statementId: statement.id, text: 'ok' })).rejects.toMatchObject({ details: { rule: 'question_text' } });
    const theirs = (await myStatements(w.biaUser.ctx, {})).statements[0]!;
    await expect(askStatementQuestion(w.anaUser.ctx, { statementId: theirs.id, text: 'Por que o desconto?' })).rejects.toMatchObject({ code: 'not_found' });
    const asked = await askStatementQuestion(w.anaUser.ctx, { statementId: statement.id, text: 'O adicional noturno de outubro não aparece. Podem verificar?' });
    expect(await actionsOn(w.t, asked.id)).toContain('payroll.payroll_statement_question.asked');
    const queue = await statementQuestions(w.analyst.ctx, { state: 'open' });
    expect(queue).toEqual([expect.objectContaining({ id: asked.id, statementId: statement.id, runId: run.id, periodKey: '2026-11', kind: 'payslip', state: 'open' })]);
    expect((await runStatements(w.analyst.ctx, { runId: run.id })).statements.find(row => row.id === statement.id)).toMatchObject({ openQuestions: 1 });
    await answerStatementQuestion(w.analyst.ctx, { questionId: asked.id, answer: 'Entra na folha de novembro como diferença.' }, { expectedVersion: queue[0]!.version });
    const detail = await myStatement(w.anaUser.ctx, { id: statement.id });
    expect(detail.thread).toEqual([expect.objectContaining({ state: 'answered', answer: 'Entra na folha de novembro como diferença.' })]);
    expect(await actionsOn(w.t, asked.id)).toContain('payroll.payroll_statement_question.answered');
    await closeStatementQuestion(w.anaUser.ctx, { questionId: asked.id });
    await expect(answerStatementQuestion(w.analyst.ctx, { questionId: asked.id, answer: 'Mais uma coisa.' })).rejects.toMatchObject({ details: { rule: 'question_closed' } });
    // The statement itself never changed.
    expect((await myStatement(w.anaUser.ctx, { id: statement.id })).state).toBe('published');
    // Bia cannot close Ana's question, payroll can close its own.
    const second = await askStatementQuestion(w.anaUser.ctx, { statementId: statement.id, text: 'E o vale-transporte?' });
    await expect(closeStatementQuestion(w.biaUser.ctx, { questionId: second.id })).rejects.toMatchObject({ code: expect.stringMatching(/no_access|no_permission/) });
    await expect(closeStatementQuestion(w.analyst.ctx, { questionId: second.id })).resolves.toMatchObject({ state: 'closed' });
  });

  it('opens the person\'s own codes to workers and former workers (ADR 0081), and nobody else\'s rule', () => {
    expect(capabilityRegistrations().find(item => item.code === 'huvela.payroll.view_own')).toMatchObject({ owner: 'payroll', self: 'read', manager: 'none', stages: ['worker', 'former'] });
    expect(capabilityRegistrations().find(item => item.code === 'huvela.payroll.ask')).toMatchObject({ owner: 'payroll', self: 'write', manager: 'none', stages: ['worker', 'former'] });
    expect(capabilityRegistrations().find(item => item.code === 'huvela.payroll.publish')).toMatchObject({ self: 'none', manager: 'none' });
  });

  it('declares what it holds in the Processing Registry', () => {
    expect(privacy.map(item => item.activity)).toEqual(expect.arrayContaining(['payroll.results', 'payroll.statements']));
  });
});

/** A run of `legalEntityId` through hand-off and acceptance, with one statement for a new hire there; it returns the hire. */
async function acceptedFor(t: TestContext, legalEntityId: Id): Promise<{ runId: Id; hired: Hired }> {
  realPeople(t);
  const hired = await hire(t, legalEntityId);
  await installStarterElements(t.ctx, { legalEntityId });
  const schedule = (await paySchedules(t.ctx, { legalEntityId })).find(item => item.isDefault)!.id;
  const run = await openRun(t.ctx, { legalEntityId, payScheduleId: schedule, periodDate: day('2026-11-15'), runKind: 'regular' });
  await refreshInputs(t.ctx, { runId: run.id });
  const approver = await approverFor(t, legalEntityId);
  const submitted = await submitRun(t.ctx, { runId: run.id });
  await approve(approver, submitted.approvalCaseId!);
  await runDue(t.ctx);
  await recordDispatch(t.ctx, { runId: run.id, channel: 'outside', recipient: 'Gabinete Teste' });
  await receiveResult(t.ctx, { runId: run.id, files: [{ name: `holerite_${hired.registrationNumber}.pdf`, content: pdf(hired.registrationNumber) }] });
  for (const version of await runResults(t.ctx, { runId: run.id })) {
    for (const match of version.matches) await confirmStatementMatch(t.ctx, { matchId: match.id, action: 'confirm' });
  }
  await acceptResult(t.ctx, { runId: run.id });
  return { runId: run.id, hired };
}

async function cancelBeforeHandOff(w: World, runId: Id): Promise<void> {
  const { cancelRun } = await import('../../../server/areas/payroll');
  const current = await runDetail(w.t.ctx, { runId });
  await cancelRun(w.analyst.ctx, { runId, reason: 'Aberta para o teste.' }, { expectedVersion: current.version });
}

describeAccessCases({
  name: 'GET /api/huvela/ui/payroll/runs/[runId]/statements',
  route: runStatementsRoute,
  arrange: async (t) => {
    const [legalEntityId] = await testLegalEntities(t, 1);
    const { runId } = await acceptedFor(t, legalEntityId!);
    return { method: 'GET', params: { runId } };
  },
  population: {
    capability: 'huvela.payroll.view',
    expect: 'absent',
    arrange: async (t, subject) => {
      const { runId, hired } = await acceptedFor(t, subject.legalEntityId);
      return { request: { method: 'GET', params: { runId } }, markers: [hired.relationshipId] };
    },
  },
  dataClasses: {
    capability: 'huvela.payroll.view',
    classes: ['payroll_financial'],
    fields: ['withheldReason'],
    arrange: async (t, subject) => {
      const { runId } = await acceptedFor(t, subject.legalEntityId);
      return { request: { method: 'GET', params: { runId } } };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/payroll/me/statements',
  route: myStatementsRoute,
  arrange: async () => ({ method: 'GET' }),
  anotherOrganization: response => expect(response.status).toBeLessThan(500),
});
