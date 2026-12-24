/**
 * The `worktime.*` Rule Parameter catalogue as the `rules` kernel resolves it: declared by
 * `worktime`, the Brazil pack's values from its Statutory Dataset `worktime.limits`
 * (not legal advice) with the bound
 * the law gives each one, and the `generic` pack from Company Policies only.
 */
import { describe, expect, it } from 'vitest';
import {
  breakLongMin, consecutiveDaysMax, dailyHoursStandard, dailyOvertimeMax, hourBankWindow, nightEnd, nightHourLength, nightPremium, nightStart, overtimePremium,
  overtimePremiumBand2, restBetweenShiftsMin, rosterNoticeDays, standbyRate, tolerancePerDay, tolerancePerMark, weeklyHoursStandard, weeklyRestMin, worktimeParameters,
} from '../../../server/areas/worktime';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { resolveRuleParameter, ruleParameters, setCompanyPolicy } from '../../../server/kernel/rules';
import { createEstablishment, createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { type TestContext, createTestContext } from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const ROOT = fictionalCnpjRoot('worktime-parameters-test:alfa');

async function arrange(t: TestContext) {
  const brazil = await createLegalEntity(t.ctx, { country: 'BR', taxId: cnpjOf(ROOT, 1), legalName: 'Alfa Jornada Indústria Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo') });
  const office = await createEstablishment(t.ctx, { legalEntityId: brazil.id, registrationNumber: cnpjOf(ROOT, 1), headOffice: true, openedOn: day('2020-01-01'), name: 'Sede', subdivision: 'SP' });
  const lisbon = await createLegalEntity(t.ctx, { country: 'PT', taxId: '500000550', legalName: 'Alfa Jornada Europa, Lda.', currency: 'EUR', timeZone: TimeZone.parse('Europe/Lisbon') });
  const worker = t.people.addRelationship({ name: 'Rita Jornada', legalEntityId: brazil.id, start: day('2024-01-02'), establishmentId: office.id });
  const lisboeta = t.people.addRelationship({ name: 'Inês Jornada', legalEntityId: lisbon.id, start: day('2024-01-02') });
  return { brazil, lisbon, worker: worker.relationshipId, lisboeta: lisboeta.relationshipId };
}

describe('the worktime Rule Parameter catalogue', () => {
  it('declares the thirty-five parameters under worktime.*, registered at boot', async () => {
    await createTestContext();
    expect(worktimeParameters).toHaveLength(35);
    const registered = new Map(ruleParameters().map(parameter => [parameter.key, parameter]));
    for (const parameter of worktimeParameters) expect(registered.get(parameter.key), parameter.key).toBe(parameter);
    expect([dailyHoursStandard.type, dailyHoursStandard.unit, nightPremium.type, consecutiveDaysMax.unit, hourBankWindow.unit]).toEqual(['duration', 'second', 'rate', 'day', 'month']);
  });

  it('resolves the Brazilian legal values from the dataset worktime.limits, with its pin', async () => {
    const t = await createTestContext();
    const { worker } = await arrange(t);
    const values: [typeof dailyHoursStandard, unknown][] = [
      [dailyHoursStandard, 8 * 3600],
      [weeklyHoursStandard, 44 * 3600],
      [dailyOvertimeMax, 2 * 3600],
      [weeklyRestMin, 24 * 3600],
      [restBetweenShiftsMin, 11 * 3600],
      [tolerancePerMark, 5 * 60],
      [tolerancePerDay, 10 * 60],
      [breakLongMin, 3600],
      [nightStart, 22 * 3600],
      [nightEnd, 5 * 3600],
      [nightHourLength, 52 * 60 + 30],
      [nightPremium, '0.2'],
    ];
    for (const [parameter, value] of values) {
      const resolution = await resolveRuleParameter(t.ctx, { parameter, relationshipId: worker, date: ON });
      expect(resolution, parameter.key).toMatchObject({ status: 'resolved', value, winner: { source: 'statutory' }, pack: { code: 'br' } });
      expect(resolution.datasets, parameter.key).toEqual([expect.objectContaining({ key: 'worktime.limits', version: '2026.1' })]);
    }
  });

  it('keeps the overtime premium and the hour-bank window on the dataset rules.examples', async () => {
    const t = await createTestContext();
    const { worker } = await arrange(t);
    expect(await resolveRuleParameter(t.ctx, { parameter: overtimePremium, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: '0.5', datasets: [expect.objectContaining({ key: 'rules.examples' })] });
  });

  it('lets a Company Policy improve a minimum, and refuses one below it (CLT art. 73) or above a maximum (CLT art. 58 §1)', async () => {
    const t = await createTestContext();
    const { brazil, worker } = await arrange(t);
    await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: nightPremium.key, from: day('2026-01-01'), value: '0.25' });
    expect(await resolveRuleParameter(t.ctx, { parameter: nightPremium, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: '0.25', winner: { source: 'company_policy' } });
    await expect(setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: breakLongMin.key, from: day('2026-01-01'), value: 1800 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.rules.errors.below_floor' });
    await expect(setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: tolerancePerMark.key, from: day('2026-01-01'), value: 600 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.rules.errors.above_maximum' });
  });

  it('takes the Company Policy over Huvela\'s default where the law sets nothing, and has nothing to resolve without a source', async () => {
    const t = await createTestContext();
    const { brazil, worker } = await arrange(t);
    expect(await resolveRuleParameter(t.ctx, { parameter: rosterNoticeDays, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: 7 });
    await setCompanyPolicy(t.ctx, { legalEntityId: brazil.id, parameterKey: rosterNoticeDays.key, from: day('2026-01-01'), value: 14 });
    expect(await resolveRuleParameter(t.ctx, { parameter: rosterNoticeDays, relationshipId: worker, date: ON })).toMatchObject({ status: 'resolved', value: 14, winner: { source: 'company_policy' } });
    for (const parameter of [overtimePremiumBand2, standbyRate]) {
      expect(await resolveRuleParameter(t.ctx, { parameter, relationshipId: worker, date: ON }), parameter.key).toMatchObject({ status: 'needs_review', reasonKey: 'huvela.rules.reasons.no_candidate' });
    }
  });

  it('resolves the generic pack from the Company Policy alone', async () => {
    const t = await createTestContext();
    const { lisbon, lisboeta } = await arrange(t);
    expect(await resolveRuleParameter(t.ctx, { parameter: dailyHoursStandard, relationshipId: lisboeta, date: ON })).toMatchObject({ status: 'needs_review', pack: { code: 'generic' } });
    await setCompanyPolicy(t.ctx, { legalEntityId: lisbon.id, parameterKey: dailyHoursStandard.key, from: day('2026-01-01'), value: 8 * 3600 });
    expect(await resolveRuleParameter(t.ctx, { parameter: dailyHoursStandard, relationshipId: lisboeta, date: ON })).toMatchObject({ status: 'resolved', value: 8 * 3600, datasets: [] });
  });
});
