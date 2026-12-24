import { describe, expect, it } from 'vitest';
import { equityReportCycleKind, equityRun, openReportCycle, recordPublication, recordQuestionnaire, recordReportReceived, releaseRun, reportCycle, runAnalysis, saveActionPlan, saveAnalysis } from '../../../server/areas/compensation';
import { compensationEquityQuestionnaireAnswer, compensationEquityRun } from '../../../server/areas/compensation/equity/schema';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { activatePlan, plan } from '../../../server/kernel/action-plans';
import { evaluateBoard, officialFigure, registerBoard } from '../../../server/kernel/analytics';
import { storeDocument } from '../../../server/kernel/documents';
import { defaults as documentsDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { newId } from '../../../server/kernel/ids';
import { createTestContext, expectAuditEvent, expectImmutable, grantFor } from '../../support';
import { testEstablishment } from '../people/placement';

const on = LocalDate.parse('2026-03-15');
registerDefaults('documents', documentsDefaults);

async function setup() {
  const t = await createTestContext({ permissions: 'all' });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('equity-test'), 1), legalName: 'Teste de Equidade Ltda.',
    currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await grantFor(t, t, { capabilities: ['huvela.pay_equity.run', 'huvela.pay_equity.view', 'huvela.documents.view', 'huvela.documents.manage'], legalEntityIds: [entity.id] });
  const establishmentId = await testEstablishment(t, entity.id);
  return { t, entity, input: { establishmentId, on, voluntary: true } };
}

describe('Equity Report Cycles', () => {
  it('pins a voluntary cycle and appends confirmed questionnaire evidence with a version check', async () => {
    const { t, input } = await setup();
    const cycle = await expectAuditEvent(t, { action: 'compensation.equity_report.opened' }, () => openReportCycle(t.ctx, input));
    expect(cycle).toMatchObject({ eligibility: { state: 'not_required' }, period: '2026-h1', publication: null, report: null });
    const answers = Object.fromEntries(cycle.questions.map(key => [key, 'not_applicable' as const]));
    await expectAuditEvent(t, { action: 'compensation.equity_report.questionnaire_recorded' }, () => recordQuestionnaire(
      t.ctx, { cycleId: cycle.id, answers, submittedOn: null }, { expectedVersion: cycle.version },
    ));
    await expect(recordQuestionnaire(t.ctx, { cycleId: cycle.id, answers, submittedOn: null }, { expectedVersion: cycle.version }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    const saved = await reportCycle(t.ctx, { cycleId: cycle.id });
    expect(saved.questionnaire).toMatchObject({ answers, submittedOn: null });
    const outsider = await t.asUser({ id: 'equity-no-grant' }, { permissions: ['huvela.pay_equity.run'] });
    await expect(reportCycle(outsider.ctx, { cycleId: cycle.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(recordPublication(t.ctx, {
      cycleId: cycle.id, publishedOn: on, url: 'https://example.test/report', evidenceDocumentId: cycle.id,
    }, { expectedVersion: saved.version })).rejects.toMatchObject({ details: { rule: 'report_required' } });
    await expectImmutable(t, compensationEquityQuestionnaireAnswer);
  });

  it('pins issued evidence and requires worker and union participation to activate the kernel plan', async () => {
    const { t, entity, input } = await setup();
    await ensureDefaults(t.ctx);
    const cycle = await openReportCycle(t.ctx, input);
    const upload = (title: string) => storeDocument(t.ctx, {
      type: 'employment_contract', title, legalEntityId: entity.id, dataClass: 'employment',
      subject: { kind: equityReportCycleKind, id: cycle.id }, file: { name: 'evidence.pdf', content: Buffer.from('%PDF-1.4\nFictional fixture\n%%EOF').toString('base64') },
    });
    const official = await upload('Fictional report fixture');
    const received = await recordReportReceived(t.ctx, { cycleId: cycle.id, documentId: official.id, receivedOn: on }, { expectedVersion: cycle.version });
    expect(received.report).toMatchObject({ documentId: official.id, versionId: official.current?.id });
    const proof = await upload('Fictional publication fixture');
    const published = await recordPublication(t.ctx, {
      cycleId: cycle.id, evidenceDocumentId: proof.id, publishedOn: on, url: 'https://example.test/report',
    }, { expectedVersion: received.version });
    expect(published.publication).toMatchObject({ documentId: proof.id, publishedOn: on });
    const notification = await upload('Fictional notice fixture');
    const owner = t.people.addRelationship({ name: 'Lia Teste', legalEntityId: entity.id, start: on });
    const draftInput = { cycleId: cycle.id, title: 'Rever os critérios', ownerPersonId: owner.personId, notificationDocumentId: notification.id, notifiedOn: on };
    const draft = await saveActionPlan(t.ctx, draftInput);
    expect(await plan(t.ctx, { planId: draft.planId })).toMatchObject({ originKind: 'compensation.equity', dueOn: '2026-06-13' });
    const figure = { code: 'compensation.equal_pay_cycle', scope: { kind: 'establishment', id: input.establishmentId } as const, date: on };
    expect(await officialFigure(t.ctx, figure)).toMatchObject({
      href: `/huvela/compensation/equity/reports/${cycle.id}`,
      memory: { status: 'not_applicable', facts: { eligibility: 'not_required', publication: 'published', actionPlanDueOn: '2026-06-13' } },
    });
    const scoped = await t.asUser({ id: 'equity-unit-only' }, { permissions: ['huvela.pay_equity.run'] });
    await grantFor(t, scoped, { capabilities: ['huvela.pay_equity.run'], legalEntityIds: [entity.id], unitIds: [newId()] });
    await expect(officialFigure(scoped.ctx, figure)).rejects.toMatchObject({ code: 'no_access' });
    const lacking = await t.asUser({ id: 'equity-view-only' }, { permissions: ['huvela.insights.view'] });
    await grantFor(t, lacking, { capabilities: ['huvela.pay_equity.run'], legalEntityIds: [entity.id] });
    await expect(officialFigure(lacking.ctx, figure)).rejects.toMatchObject({ code: 'no_access' });
    await expect(activatePlan(t.ctx, { planId: draft.planId }, { expectedVersion: draft.version }))
      .rejects.toMatchObject({ i18nKey: 'huvela.compensation.equity.errors.plan_participation_required' });
  });
});

it('pins reproducible results and releases an immutable suppresssed run', async () => {
  const { t, entity } = await setup();
  const spec = await saveAnalysis(t.ctx, { legalEntityId: entity.id, title: 'Equidade', referenceOn: on, currency: 'BRL', reference: 'male' });
  const input = { analysisVersionId: spec.versionId };
  const first = await runAnalysis(t.ctx, input);
  expect(first.snapshot.cells).toMatchObject([{ group: null, state: 'suppressed', meanGap: null, medianGap: null }]);
  expect((await runAnalysis(t.ctx, input)).snapshot.cells).toEqual(first.snapshot.cells);
  const unregister = registerBoard({ code: 'test.equity', labelKey: 'test.equity', audience: 'hr', permission: 'huvela.insights.view',
    tiles: [{ key: 'equity', released: 'compensation.equity_runs', display: 'table', months: 1 }] });
  try {
    const tile = async (ctx: typeof t.ctx, scope: Parameters<typeof evaluateBoard>[1]['scope']) => (await evaluateBoard(ctx, { code: 'test.equity', on, scope })).tiles[0];
    const legalEntity = { kind: 'legal_entity', id: entity.id } as const;
    expect(await tile(t.ctx, legalEntity)).toMatchObject({ kind: 'released', cells: { cells: [] } });
    await expectAuditEvent(t, { action: 'compensation.equity_run.released' }, () => releaseRun(t.ctx, { runId: first.id }));
    const whole = await tile(t.ctx, legalEntity);
    expect(whole).toMatchObject({ kind: 'released', cells: { cells: [expect.objectContaining({ state: 'suppressed', value: null }), expect.objectContaining({ state: 'suppressed', value: null })] } });
    expect(await tile(t.ctx, { kind: 'organization' })).toEqual(whole);
    expect(await tile(t.ctx, { kind: 'establishment', id: (await testEstablishment(t, entity.id)) })).toMatchObject({ kind: 'released', cells: { cells: [] } });
    const outsider = await t.asUser({ id: 'insights-only' }, { permissions: ['huvela.insights.view'] });
    expect(await tile(outsider.ctx, legalEntity)).toMatchObject({ kind: 'error', error: { code: 'no_permission' } });
  }
  finally {
    unregister();
  }
  const released = await equityRun(t.ctx, { runId: first.id });
  expect(released).toMatchObject({ snapshot: first.snapshot, releasedAt: expect.any(String) });
  await expectImmutable(t, compensationEquityRun);
});
