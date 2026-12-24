/**
 * Money, date and month-day Rule Parameters and qualified parameters through the rules module's
 * entry point: a qualified money parameter resolved from a Company Policy row
 * with its provenance, a floor refusing a row below it, money of another currency or unit refused,
 * the readings and watches a Resolution exposes, and a policy write raising an impact on a lock
 * watching `rules.resolution`.
 *
 * The parameters are test parameters with a test precedence for the `br` pack (a floor of
 * R$ 1.621,00 per month, fictional for the test): `pay.salary_floor` and the other area parameters
 * are not this module's.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { deterministicId } from '../../../server/kernel/ids';
import { definePeriodOwner } from '../../../server/kernel/periods';
import {
  type FloorCheck, type MoneyValue, type PrecedenceDecision, type PrecedenceInput, compareRuleValues, defineRuleParameter, implementRuleParameter,
  registerRuleImplementation, resolveRuleParameter, setCompanyPolicy,
} from '../../../server/kernel/rules';
import { overtimePremium } from '../../../server/areas/worktime';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { Instant, LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { br } from '../../../server/packs/br/pack';
import { type TestContext, createTestContext } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const ROOT = fictionalCnpjRoot('rules-qualified-test:alpha');
const JOB_A = deterministicId('rules-qualified-test', 'job-a');
const JOB_B = deterministicId('rules-qualified-test', 'job-b');
const JOB_C = deterministicId('rules-qualified-test', 'job-c');

const brl = (amount: string, unit: MoneyValue['unit'] = 'per_month'): MoneyValue => ({ amount, currency: 'BRL', unit });
const FLOOR = brl('1621.00');

const floor = defineRuleParameter({
  key: 'test-rules.salary_floor',
  type: 'money',
  unit: 'per_month',
  labelKey: 'test.salary_floor',
  qualifiers: { job: { kind: 'id' }, hours_band: { kind: 'code', values: ['h44', 'h36'] } },
});
const baseDate = defineRuleParameter({ key: 'test-rules.base_date', type: 'month_day', unit: 'none', labelKey: 'test.base_date' });
const firstPayment = defineRuleParameter({ key: 'test-rules.first_payment', type: 'date', unit: 'none', labelKey: 'test.first_payment' });

/** Every non-statutory amount is checked against the floor; the Company Policy wins when it passes. */
function floorPrecedence(input: PrecedenceInput): PrecedenceDecision {
  const floorChecks: FloorCheck[] = input.candidates
    .filter(candidate => candidate.value !== null)
    .map(candidate => ({
      candidateId: candidate.id,
      bound: 'minimum',
      limit: FLOOR,
      passed: (compareRuleValues('money', candidate.value!, FLOOR) ?? -1) >= 0,
      reference: 'Lei de teste art. 1',
    }));
  const policy = input.candidates.find(candidate => candidate.source === 'company_policy');
  if (!policy) return { status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_candidate', floorChecks };
  return { status: 'resolved', winner: policy.id, floorChecks };
}

/** One source, which wins. */
function onlySource(input: PrecedenceInput): PrecedenceDecision {
  return { status: 'resolved', winner: input.candidates[0]!.id, floorChecks: [] };
}

let undo: () => void = () => {};
beforeAll(() => {
  undo = registerRuleImplementation(
    implementRuleParameter(br, floor, { precedence: floorPrecedence }),
    implementRuleParameter(br, baseDate, { precedence: onlySource }),
    implementRuleParameter(br, firstPayment, { precedence: onlySource }),
  );
});
afterAll(() => undo());

async function arrange(t: TestContext) {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Pisos Indústria Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  const office = await createEstablishment(t.ctx, {
    legalEntityId: entity.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede', subdivision: 'SP',
  });
  const worker = t.people.addRelationship({ name: 'Rita Lopes', legalEntityId: entity.id, start: day('2024-01-02'), establishmentId: office.id });
  return { entity, worker: worker.relationshipId };
}

const rows = (...entries: [Record<string, string>, MoneyValue][]) => ({ rows: entries.map(([qualifiers, value]) => ({ qualifiers, value })) });

describe('a qualified money parameter', () => {
  it('declares its schema and refuses a schema that is not closed', () => {
    expect(floor).toMatchObject({ type: 'money', unit: 'per_month', qualifiers: { job: { kind: 'id' }, hours_band: { kind: 'code', values: ['h44', 'h36'] } } });
    expect(() => defineRuleParameter({ key: 'test-rules.bad', type: 'money', unit: 'month', labelKey: 'x' })).toThrow(/unit/);
    expect(() => defineRuleParameter({ key: 'test-rules.bad', type: 'money', unit: 'per_hour', labelKey: 'x', qualifiers: { Job: { kind: 'id' } } })).toThrow(/snake_case/);
    expect(() => defineRuleParameter({ key: 'test-rules.bad', type: 'money', unit: 'per_hour', labelKey: 'x', qualifiers: { band: { kind: 'code', values: [] } } })).toThrow(/codes/);
  });

  it('resolves from the Company Policy row of the relationship\'s qualifiers, with the row as provenance', async () => {
    const t = await createTestContext();
    const { entity, worker } = await arrange(t);
    const policy = await setCompanyPolicy(t.ctx, {
      legalEntityId: entity.id,
      parameterKey: floor.key,
      from: day('2026-01-01'),
      value: rows([{ job: JOB_A }, brl('2500')], [{ job: JOB_B, hours_band: 'h36' }, brl('3000.5')]),
      note: 'Pisos internos 2026',
    });
    expect(policy.current?.value).toEqual(rows([{ job: JOB_A }, brl('2500.00')], [{ hours_band: 'h36', job: JOB_B }, brl('3000.50')]));

    const result = await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { job: JOB_A, hours_band: 'h44' } });
    expect(result).toMatchObject({ status: 'resolved', value: brl('2500.00'), unit: 'per_month', qualifiers: { job: JOB_A, hours_band: 'h44' } });
    expect(result.winner).toMatchObject({
      id: `company_policy:${policy.history[0]!.id}#0`,
      source: 'company_policy',
      row: { index: 0, qualifiers: { job: JOB_A } },
      origin: { recordId: policy.id, versionId: policy.history[0]!.id, reference: 'Pisos internos 2026' },
    });
    expect(result.floorChecks).toEqual([expect.objectContaining({ candidateId: result.winner!.id, limit: FLOOR, passed: true })]);
    expect(result.readings).toEqual([
      expect.objectContaining({ timeline: 'rules.company_policy', state: 'known', id: policy.history[0]!.id, value: null }),
      expect.objectContaining({ timeline: 'rules.individual_agreement', state: 'unknown' }),
    ]);
    expect(result.watches).toEqual([{ stream: 'rules.resolution', subjectId: entity.id }, { stream: 'rules.resolution', subjectId: worker }]);

    expect(await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { job: JOB_B, hours_band: 'h36' } }))
      .toMatchObject({ status: 'resolved', value: brl('3000.50'), winner: { row: { index: 1 } } });
  });

  it('needs review when no row matches, and is a conflict when two rows do', async () => {
    const t = await createTestContext();
    const { entity, worker } = await arrange(t);
    const policy = await setCompanyPolicy(t.ctx, {
      legalEntityId: entity.id,
      parameterKey: floor.key,
      from: day('2026-01-01'),
      value: rows([{ job: JOB_A }, brl('2500')], [{ hours_band: 'h44' }, brl('2000')]),
    });
    expect(await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { job: JOB_C, hours_band: 'h36' } }))
      .toMatchObject({ status: 'needs_review', value: null, reasonKey: 'huvela.rules.reasons.no_qualified_row' });
    expect(await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON }))
      .toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_qualified_row' });
    const version = policy.history[0]!.id;
    expect(await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { job: JOB_A, hours_band: 'h44' } })).toMatchObject({
      status: 'conflict',
      reasonKey: 'huvela.rules.reasons.overlapping_rows',
      conflict: [`company_policy:${version}#0`, `company_policy:${version}#1`],
    });
  });

  it('refuses a row below the floor, money in another currency or unit, and rows the schema does not allow', async () => {
    const t = await createTestContext();
    const { entity, worker } = await arrange(t);
    const base = { legalEntityId: entity.id, parameterKey: floor.key, from: day('2026-01-01') };
    await expect(setCompanyPolicy(t.ctx, { ...base, value: rows([{ job: JOB_A }, brl('2500')], [{ job: JOB_B }, brl('1500')]) })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      i18nKey: 'huvela.rules.errors.below_floor',
      params: { limit: 'BRL 1621.00 per_month', reference: 'Lei de teste art. 1' },
      details: { issues: [{ path: ['value.rows.1.value'] }] },
    });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: rows([{ job: JOB_A }, { amount: '2500', currency: 'EUR', unit: 'per_month' }]) }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.rules.errors.unit_mismatch' });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: brl('15', 'per_hour') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.rules.errors.unit_mismatch', details: { issues: [{ path: ['value'] }] } });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: rows([{ grade: 'g1' }, brl('2500')]) }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.qualifier_unknown', details: { issues: [{ path: ['value', 'rows', 0, 'qualifiers', 'grade'] }] } });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: rows([{ hours_band: 'h40' }, brl('2500')]) }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.qualifier_value' });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: rows([{ job: JOB_A }, brl('2500')], [{ job: JOB_A }, brl('2600')]) }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.row_repeated' });
    await expect(setCompanyPolicy(t.ctx, { ...base, value: { rows: [{ qualifiers: {}, value: { amount: '-1', currency: 'BRL', unit: 'per_month' } }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.value_money', details: { issues: [{ path: ['value', 'rows', 0, 'value'] }] } });
    await expect(setCompanyPolicy(t.ctx, { ...base, parameterKey: overtimePremium.key, value: { rows: [{ qualifiers: {}, value: '0.6' }] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.rows_unqualified' });
    await expect(resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { grade: 'g1' } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.qualifier_unknown' });
  });

  it('a plain amount applies whatever the qualifiers', async () => {
    const t = await createTestContext();
    const { entity, worker } = await arrange(t);
    await setCompanyPolicy(t.ctx, { legalEntityId: entity.id, parameterKey: floor.key, from: day('2026-01-01'), value: brl('1700') });
    expect(await resolveRuleParameter(t.ctx, { parameter: floor, relationshipId: worker, date: ON, qualifiers: { job: JOB_C } }))
      .toMatchObject({ status: 'resolved', value: brl('1700.00'), winner: { row: null } });
  });
});

describe('date and month-day parameters', () => {
  it('resolve from a Company Policy in their normal form, and refuse anything else', async () => {
    const t = await createTestContext();
    const { entity, worker } = await arrange(t);
    await setCompanyPolicy(t.ctx, { legalEntityId: entity.id, parameterKey: baseDate.key, from: day('2026-01-01'), value: '05-01' });
    await setCompanyPolicy(t.ctx, { legalEntityId: entity.id, parameterKey: firstPayment.key, from: day('2026-01-01'), value: '2026-06-30' });
    expect(await resolveRuleParameter(t.ctx, { parameter: baseDate, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: '05-01' });
    expect(await resolveRuleParameter(t.ctx, { parameter: firstPayment, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: '2026-06-30' });
    const base = { legalEntityId: entity.id, from: day('2027-01-01') };
    await expect(setCompanyPolicy(t.ctx, { ...base, parameterKey: baseDate.key, value: '13-01' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.value_month_day' });
    await expect(setCompanyPolicy(t.ctx, { ...base, parameterKey: firstPayment.key, value: '2026-02-30' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.rules.errors.value_date' });
  });
});

describe('the stream rules.resolution', () => {
  it('a policy written after a period closed records an impact on the lock that used the resolution', async () => {
    const clock = manualClock(Instant.parse('2026-11-01T12:00:00.000Z'));
    const t = await createTestContext({ clock });
    const { entity, worker } = await arrange(t);
    const closing = definePeriodOwner({ owner: 'rules-qualified-test', reopenPermission: 'huvela.policies.manage' });
    const october = await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: day('2026-10-15') });
    expect(october).toMatchObject({ status: 'resolved', value: '0.5' });
    const lock = await closing.lock(t.ctx, {
      kind: 'time_sheet', from: day('2026-10-01'), to: day('2026-11-01'), artifact: { kind: 'test_sheet', id: worker },
      uses: october.readings, watches: october.watches,
    });
    const august = await closing.lock(t.ctx, {
      kind: 'time_sheet', from: day('2026-08-01'), to: day('2026-09-01'), artifact: { kind: 'test_sheet', id: deterministicId('rules-qualified-test', 'august') },
      uses: [], watches: october.watches,
    });
    const policy = await setCompanyPolicy(t.ctx, { legalEntityId: entity.id, parameterKey: overtimePremium.key, from: day('2026-09-01'), value: '0.6' });
    const impacts = await closing.impacts(t.ctx);
    expect(impacts).toEqual([expect.objectContaining({
      lock: expect.objectContaining({ id: lock.id }),
      stream: 'rules.resolution',
      subjectId: entity.id,
      write: 'report',
      cause: { kind: 'company_policy_version', id: policy.history[0]!.id },
      touched: { from: '2026-09-01', to: null },
    })]);
    expect(impacts.some(impact => impact.lock.id === august.id)).toBe(false);
  });
});
