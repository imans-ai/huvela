/**
 * Operation group `elements` of the `pay` area through its entry point: the
 * Organization's Pay Elements, the starter set (classifications always `proposed`), a
 * classification proposed for a Brazilian Legal Entity, checked against the Statutory Datasets
 * and approved through `pay.classification` by a holder of the payroll approver profile who did
 * not propose it, typed refusals, the records-only country, audit events and the Watched Stream.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  PAYROLL_APPROVER_PROFILE, classificationWorklist, elementByCode, elementsForPayroll, installStarterElements, payElementDetail, payElements, pendingClassifications,
  proposeClassification, saveElement, savePaySchedule, submitClassification,
} from '../../../server/areas/pay';
import { defaults as payrollDefaults } from '../../../server/areas/payroll/defaults';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { caseTrail, decideCase } from '../../../server/kernel/approvals';
import type { Id } from '../../../server/kernel/ids';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity, getLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, auditEventsOf, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

const day = (text: string) => LocalDate.parse(text);

it('imports a processor rubric as a proposal, with its Import Run as evidence', async () => {
  const { t, br } = await world();
  await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit'] });
  registerImportJobs({ clock: t.clock });
  const { taxId } = await getLegalEntity(t.ctx, { id: br });
  const columns = ['entity_tax_id', 'code', 'description', 'kind', 'rubric_table', 'nature', 'social_security', 'income_tax', 'fgts', 'valid_from'];
  const csv = `${columns.map(key => `${key} [${key}]`).join(',')}\n${taxId},quarterly_award,Prêmio trimestral,earning,standard,1000,11,11,11,2026-12-01`;
  const started = await startRun(t.ctx, { files: [{ name: 'pay.processor_rubrics.csv', content: Buffer.from(csv).toString('base64') }], mode: 'changes', cutoverDate: day('2026-11-01') });
  await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
  await t.jobs.run({ name: VALIDATE_JOB });
  const validated = await getRun(t.ctx, { runId: started.id });
  expect(validated).toMatchObject({ state: 'validated', counts: { create: 1, errors: 0 } });
  await commitRun(t.ctx, { runId: started.id }, { expectedVersion: validated.version });
  await t.jobs.run({ name: COMMIT_JOB });
  expect(await getRun(t.ctx, { runId: started.id })).toMatchObject({ state: 'committed' });
  expect(await pendingClassifications(t.ctx, { legalEntityId: br })).toContainEqual(expect.objectContaining({ elementCode: 'quarterly_award', state: 'proposed', evidence: `Import Run ${started.id}` }));
});

beforeAll(() => {
  registerDefaults('access', accessDefaults);
  registerDefaults('payroll', payrollDefaults);
});

let entities = 0;

/** The audit actions recorded about one subject, oldest first. */
const actionsOn = async (t: TestContext, id: Id) => (await auditEventsOf(t)).filter(event => event.subject.id === id).map(event => event.action);

/** A Brazilian Legal Entity with its monthly schedule: classifications are required there. */
async function brazilian(t: TestContext): Promise<Id> {
  entities += 1;
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot(`pay-elements-test:${entities}`), 1),
    legalName: 'Empresa Teste Rubricas Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  await savePaySchedule(t.ctx, { legalEntityId: entity.id, name: 'Folha mensal', frequency: 'monthly', paymentRule: 'day_of_next_month', paymentOffset: 5, cutOffDays: 5, activeFrom: day('2026-01-01') });
  return entity.id;
}

async function world(): Promise<{ t: TestContext; br: Id; pt: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [pt] = await testLegalEntities(t, 1);
  return { t, br: await brazilian(t), pt: pt! };
}

/** A user linked to a fresh Person (the fake people port), holding a reference profile over a Legal Entity. */
async function holder(t: TestContext, id: string, profileKey: string, legalEntityId: Id): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions: ['huvela.approvals.decide', 'huvela.pay.classify', 'huvela.pay.view'] });
  const person = t.people.addRelationship({ name: id, legalEntityId, start: day('2020-01-02') });
  await linkFor(t, user, person.personId);
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === profileKey);
  if (!profile) throw new Error(`No reference profile ${profileKey}`);
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: [legalEntityId], justification: 'Test', reason: 'Test' });
  return user;
}

const element = {
  code: 'meal_allowance',
  names: { 'pt-br': 'Auxílio refeição', 'en': 'Meal allowance' },
  kind: 'earning' as const,
  inputUnit: 'amount' as const,
  calculationKinds: ['fixed_amount' as const, 'table_lookup' as const],
  recurrence: 'recurring' as const,
  changeChannel: 'command' as const,
  fixedPay: false,
};

describe('Pay Elements', () => {
  it('creates and changes an element of the Organization, never its code or kind, with audit events', async () => {
    const { t } = await world();
    const created = await saveElement(t.ctx, element);
    expect(created).toMatchObject({ code: 'meal_allowance', source: 'organization', archived: false, version: 1, classification: null });
    expect(await actionsOn(t, created.id)).toContain('pay.pay_element.created');
    await expect(saveElement(t.ctx, element)).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'code_taken' } });
    const changed = await saveElement(t.ctx, { ...element, id: created.id, names: { 'pt-br': 'Vale-refeição' }, archived: true }, { expectedVersion: 1 });
    expect(changed).toMatchObject({ names: { 'pt-br': 'Vale-refeição' }, archived: true, version: 2 });
    await expect(saveElement(t.ctx, { ...element, id: created.id, kind: 'deduction' }, { expectedVersion: 2 })).rejects.toMatchObject({ details: { rule: 'kind_fixed' } });
    await expect(saveElement(t.ctx, { ...element, id: created.id }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(saveElement(t.ctx, { ...element, code: 'X' })).rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['code'] }] } });
    expect((await payElements(t.ctx, {})).map(item => item.code)).not.toContain('meal_allowance');
    expect((await payElements(t.ctx, { includeArchived: true })).map(item => item.code)).toContain('meal_allowance');
  });

  it('installs the starter set once: the core elements everywhere, the pack\'s classifications proposed for a Brazilian entity', async () => {
    const { t, br, pt } = await world();
    const first = await installStarterElements(t.ctx, { legalEntityId: br, from: day('2026-11-10') });
    expect(first.elements).toBeGreaterThanOrEqual(40);
    expect(first.classifications).toBe(first.elements);
    expect(await installStarterElements(t.ctx, { legalEntityId: br, from: day('2026-11-10') })).toEqual({ elements: 0, classifications: 0 });
    expect(await installStarterElements(t.ctx, { legalEntityId: pt })).toEqual({ elements: 0, classifications: 0 });
    const pending = await pendingClassifications(t.ctx, { legalEntityId: br });
    expect(pending.every(item => item.state === 'proposed' && item.validFrom === day('2026-11-01') && item.packCode === 'br')).toBe(true);
    const loan = pending.find(item => item.elementCode === 'worker_credit_instalment');
    expect(loan).toMatchObject({ packData: { nature: '9253', incidences: { socialSecurity: '00', incomeTax: '9', fgts: '31' } }, needsSpecialist: ['rubricTable'] });
    expect(pending.find(item => item.elementCode === 'salary_advance')?.needsSpecialist).toEqual(['nature', 'incidences.socialSecurity', 'incidences.incomeTax', 'incidences.fgts', 'rubricTable']);
    const listed = await payElements(t.ctx, { legalEntityId: pt });
    expect(listed.every(item => item.classification === 'not_applicable')).toBe(true);
    const base = await elementByCode(t.ctx, 'base_salary');
    const read = await elementsForPayroll(t.ctx, { legalEntityId: br, elementIds: [base!.id], date: day('2026-11-15') });
    expect(read.classificationRequired).toBe(true);
    expect(read.elements.get(base!.id)?.classification).toMatchObject({ state: 'proposed', packData: { nature: '1000' } });
    expect((await elementsForPayroll(t.ctx, { legalEntityId: br, elementIds: [base!.id], date: day('2026-10-31') })).elements.get(base!.id)?.classification).toBe('missing');
    expect((await elementsForPayroll(t.ctx, { legalEntityId: pt, elementIds: [], date: day('2026-10-31') })).classificationRequired).toBe(false);
  });

  it('checks a proposed classification against the Statutory Datasets in force, and keeps their pins', async () => {
    const { t, br, pt } = await world();
    const created = await saveElement(t.ctx, element);
    const propose = (packData: Record<string, unknown>, validFrom = day('2026-12-01')) => proposeClassification(t.ctx, { elementId: created.id, legalEntityId: br, validFrom, active: true, packData });
    await expect(propose({ nature: '1234' })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.pack.br.pay.elements.errors.nature' });
    await expect(propose({ nature: '1000', incidences: { incomeTax: '9999' } })).rejects.toMatchObject({ details: { issues: [{ path: ['packData', 'incidences', 'incomeTax'] }] } });
    // 15 is an insured-only social security code: nature 1000 does not admit it, 1017 (a third of vacation pay) does.
    await expect(propose({ nature: '1000', incidences: { socialSecurity: '15' } })).rejects.toMatchObject({ i18nKey: 'huvela.pack.br.pay.elements.errors.insured_only' });
    // 9253 (eConsignado) is in force only from July 2024.
    await expect(propose({ nature: '9253' }, day('2024-01-01'))).rejects.toMatchObject({ i18nKey: 'huvela.pack.br.pay.elements.errors.nature' });
    await expect(propose({ nature: '1000' }, day('2026-12-15'))).rejects.toMatchObject({ details: { rule: 'valid_from_period_start' } });
    await expect(proposeClassification(t.ctx, { elementId: created.id, legalEntityId: pt, validFrom: day('2026-12-01'), active: true, packData: {} }))
      .rejects.toMatchObject({ details: { rule: 'classification_not_applicable' } });
    const proposed = await propose({ nature: '1017', incidences: { socialSecurity: '15', incomeTax: '11', fgts: '11' } });
    expect(proposed).toMatchObject({ state: 'proposed', validFrom: day('2026-12-01'), approvalCaseId: expect.any(String) });
    expect(proposed.datasetPins.map(pin => pin.key)).toEqual(['pay.element-natures', 'pay.social-security-incidences', 'pay.income-tax-incidences', 'pay.fgts-incidences']);
    expect(await actionsOn(t, proposed.id)).toContain('pay.pay_element_classification.proposed');
  });

  it('approves a classification through its Approval Case: the proposer is excluded, a payroll approver decides', async () => {
    const { t, br } = await world();
    const proposer = await holder(t, 'proposer', PAYROLL_APPROVER_PROFILE, br);
    const approver = await holder(t, 'approver', PAYROLL_APPROVER_PROFILE, br);
    const created = await saveElement(t.ctx, element);
    const proposed = await proposeClassification(proposer.ctx, { elementId: created.id, legalEntityId: br, validFrom: day('2026-12-01'), active: true, packData: { nature: '1000', incidences: { socialSecurity: '11', incomeTax: '11', fgts: '11' } } });
    expect(await classificationWorklist(approver.ctx, {})).toContainEqual(expect.objectContaining({ id: proposed.id, state: 'proposed', submitted: true }));
    expect(await classificationWorklist(approver.ctx, { legalEntityId: await brazilian(t) })).toEqual([]);
    const ungranted = await t.asUser({ id: 'ungranted', name: 'Ungranted' }, { permissions: ['huvela.pay.view'] });
    expect(await classificationWorklist(ungranted.ctx, {})).toEqual([]);
    await expect(decideCase(proposer.ctx, { caseId: proposed.approvalCaseId!, outcome: 'approved' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'approvals.not_an_approver' } });
    expect((await decideCase(approver.ctx, { caseId: proposed.approvalCaseId!, outcome: 'approved' })).state).toBe('approved');
    const detail = await payElementDetail(t.ctx, { id: created.id });
    expect(detail.classifications[0]).toMatchObject({ id: proposed.id, state: 'approved', approvedBy: 'approver', approvalCaseId: proposed.approvalCaseId });
    expect(await actionsOn(t, proposed.id)).toContain('pay.pay_element_classification.approved');
    expect((await caseTrail(approver.ctx, { caseId: proposed.approvalCaseId! })).decisions.at(-1)?.actor.userId).toBe('approver');
    // An approved version is never rewritten: a change is a new version from a later period.
    await expect(proposeClassification(t.ctx, { elementId: created.id, legalEntityId: br, validFrom: day('2026-12-01'), active: true, packData: { nature: '1099' } }))
      .rejects.toMatchObject({ details: { rule: 'classification_approved' } });
    const replacement = await proposeClassification(proposer.ctx, { elementId: created.id, legalEntityId: br, validFrom: day('2027-01-01'), active: false, packData: { nature: '1000', incidences: { socialSecurity: '11', incomeTax: '11', fgts: '11' } } });
    await decideCase(approver.ctx, { caseId: replacement.approvalCaseId!, outcome: 'approved' });
    expect(await classificationWorklist(approver.ctx, {})).toEqual([
      expect.objectContaining({ id: replacement.id, state: 'approved', previousFrom: day('2026-12-01') }),
    ]);
  });

  it('refuses a rejected proposal and sends a starter version to its case on request', async () => {
    const { t, br } = await world();
    const approver = await holder(t, 'approver-2', PAYROLL_APPROVER_PROFILE, br);
    await installStarterElements(t.ctx, { legalEntityId: br, from: day('2026-11-10') });
    const award = (await pendingClassifications(t.ctx, { legalEntityId: br })).find(item => item.elementCode === 'award')!;
    expect(award.approvalCaseId).toBeNull();
    const submitted = await submitClassification(t.ctx, { id: award.id });
    expect(submitted.approvalCaseId).not.toBeNull();
    await decideCase(approver.ctx, { caseId: submitted.approvalCaseId!, outcome: 'rejected', comment: 'A natureza depende da política de premiação.' });
    expect((await pendingClassifications(t.ctx, { legalEntityId: br })).map(item => item.id)).not.toContain(award.id);
    await expect(submitClassification(t.ctx, { id: award.id })).rejects.toMatchObject({ details: { rule: 'classification_not_proposed' } });
    expect(await actionsOn(t, award.id)).toEqual(expect.arrayContaining(['pay.pay_element_classification.submitted', 'pay.pay_element_classification.refused']));
  });
});
