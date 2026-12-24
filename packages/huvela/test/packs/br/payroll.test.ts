/**
 * The `br` pack's payroll deadline dataset, `payroll.payment-deadlines`, which the
 * `payroll.calendar` port reads. Golden dates are the monthly salary's deadline (CLT art.
 * 459, § 1º: fifth business day of the next month, Saturday counting), evaluated by the calendar
 * kernel on the pack's own day kinds and holidays.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type CalendarYear, deadline, evaluate } from '../../../server/kernel/calendar/domain/calendar';
import { assembleYear } from '../../../server/kernel/calendar/domain/year';
import { contentHash, readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION, br } from '../../../server/packs/br';
import { brDayKinds, brHolidays } from '../../../server/packs/br/calendar';
import { brPaymentDeadlines, brPayrollDatasets, checkPaymentDeadlines, paymentDeadline, brPayrollQuantities } from '../../../server/packs/br/payroll';

const day = (text: string) => LocalDate.parse(text);
const version = brPaymentDeadlines.dataset.versions[0]!;
const content = version.content;

describe('Brazilian payroll quantities', () => {
  // Lei 4.090 and Decreto 57.155.
  it.each([['2026-03-17', 10], ['2026-03-18', 9]])('counts the real calendar from %s', (start, expected) => {
    expect(brPayrollQuantities.implementation.twelfths({ year: 2026, asOf: day('2026-12-31'), service: [{ from: day(start), to: day('2026-12-31') }], excluded: [] }).twelfths).toBe(expected);
  });

  // CLT arts. 143 and 145. Variable averages and the double-pay base remain for the processor.
  it('passes the elected advance and separates sold, late and rested days', () => {
    expect(brPayrollQuantities.implementation.vacationInputs({ startsOn: day('2026-11-10'), days: 20, soldDays: 10, lateDays: 3, thirteenthAdvance: true }))
      .toMatchObject({ days: 20, soldDays: 10, lateDays: 3, thirteenthAdvance: true, payBy: day('2026-11-08') });
  });

  // CLT art. 487: projection for avos, not days worked; the deadline needs specialist review.
  it('includes projected July for notice paid in lieu, without calling it work', () => {
    expect(brPayrollQuantities.implementation.terminationInputs({
      modality: 'dismissal_without_cause', officialCode: '02', lastDayWorked: day('2026-06-15'), terminationDate: day('2026-06-15'),
      projectedEnd: day('2026-07-24'), noticeDays: 39, noticeRegime: 'paid_in_lieu', balanceDays: 15,
      service: [{ from: day('2026-01-01'), to: day('2026-06-15') }], excluded: [],
    })).toMatchObject({ balanceDays: 15, thirteenthTwelfths: 7, fgtsFinePercent: 40, payBy: day('2026-06-25'), status: 'needs_review' });
  });
});

/** The pack's calendar for a place in São Paulo with no municipal coverage, 2026 and 2027. */
function source() {
  const years = new Map<number, CalendarYear>();
  for (const year of [2026, 2027]) {
    const on = day(`${year}-01-01`);
    years.set(year, assembleYear({
      year,
      place: { subdivision: 'SP', municipalityCode: null, establishment: false },
      dayKinds: readDataset(brDayKinds, on),
      holidays: readDataset(brHolidays, on),
      organizationDays: [],
    }));
  }
  return (year: number) => years.get(year);
}

function salaryDeadline(periodEnd: string) {
  const reading = paymentDeadline(content, 'regular');
  if (reading.status !== 'found') throw new Error(`unexpected ${reading.status}`);
  const result = evaluate(source(), reader => deadline(reader, reading.rule, day(periodEnd)));
  if (result.status !== 'found') throw new Error(`unexpected ${result.status}`);
  return result.value.date;
}

function copy(locale: string): Record<string, unknown> {
  const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
  const tree: Record<string, unknown> = {};
  const merge = (into: Record<string, unknown>, from: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(from)) {
      const held = into[key];
      if (value && typeof value === 'object' && held && typeof held === 'object') merge(held as Record<string, unknown>, value as Record<string, unknown>);
      else into[key] = value;
    }
  };
  for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) merge(tree, JSON.parse(readFileSync(`${folder}${file}`, 'utf8')) as Record<string, unknown>);
  return tree;
}

const lookup = (tree: Record<string, unknown>, key: string): unknown =>
  key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), tree);

describe('the br payment deadlines dataset', () => {
  it('validates, and carries its version, coverage, hash and sources', () => {
    expect(brPayrollDatasets.map(statutory => statutory.dataset.key)).toEqual(['payroll.payment-deadlines']);
    expect(version).toMatchObject({ version: '2026.1', validFrom: day('2017-11-11'), coverageUntil: day('2027-12-31') });
    expect(version.hash).toBe(contentHash(content));
    expect(version.sources.length).toBeGreaterThan(0);
    expect(checkPaymentDeadlines(content)).toEqual([]);
    expect(content.deadlines.every(entry => entry.source.length > 0)).toBe(true);
  });

  it('is marked incomplete, and every open part names an entry of the needs-validation list', () => {
    expect(version.incomplete).toBe('huvela.pack.br.payroll.datasets.payment_deadlines_incomplete');
    const ids = new Set(BR_NEEDS_VALIDATION.map(entry => entry.id));
    for (const entry of content.deadlines) {
      for (const id of entry.needsValidation) expect(ids.has(id), id).toBe(true);
      if (entry.unconfirmed.length > 0) expect(entry.needsValidation, entry.runKind).toContain('br.payroll.non-business-day-shift');
    }
    expect(content.deadlines.filter(entry => entry.unconfirmed.length > 0).map(entry => entry.runKind)).toEqual(['thirteenth_first', 'thirteenth_second', 'vacation', 'termination']);
  });

  it('resolves inside its coverage, answers stale past it, and has no version before 2017-11-11', () => {
    expect(readDataset(brPaymentDeadlines, day('2026-11-14'))).toMatchObject({ status: 'found', pin: { pack: 'br', release: br.release, key: 'payroll.payment-deadlines', version: '2026.1' } });
    expect(readDataset(brPaymentDeadlines, day('2028-01-01'))).toEqual({ status: 'stale_dataset', key: 'payroll.payment-deadlines', pack: 'br', release: br.release, coverageUntil: day('2027-12-31') });
    expect(readDataset(brPaymentDeadlines, day('2017-11-10'))).toMatchObject({ status: 'unsupported', reason: 'before_first_version' });
  });

  it.each(['pt-br', 'en', 'es'])('has its name and incompleteness note in %s', (locale) => {
    const tree = copy(locale);
    const keys = [brPaymentDeadlines.labelKey, version.incomplete ?? ''];
    expect(keys.filter(key => typeof lookup(tree, key) !== 'string')).toEqual([]);
  });
});

describe('the payment deadline of a Run Kind', () => {
  it('gives the monthly salary\'s rule: five labour business days after the end of the period', () => {
    expect(paymentDeadline(content, 'regular')).toEqual({
      status: 'found',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      source: 'CLT (Decreto-Lei 5.452/1943), art. 459, § 1º',
      needsValidation: ['br.payroll.fifth-business-day'],
    });
  });

  // CLT art. 459, § 1º: by the fifth business day of the next month, Saturday counting.
  it.each([
    ['2026-11-30', '2026-12-05', 'Saturday 5 December counts'],
    ['2026-03-31', '2026-04-07', 'Good Friday (3 April) and Sunday are passed over, Saturday 4 April counts'],
    ['2026-08-31', '2026-09-05', 'Saturday 5 September counts, before Independence Day on Monday'],
  ])('falls on %s + 5 business days = %s (%s)', (periodEnd, expected) => {
    expect(salaryDeadline(periodEnd)).toBe(expected);
  });

  it.each(['thirteenth_first', 'thirteenth_second', 'vacation', 'termination'])('reports %s as unconfirmed rather than computing a date', (runKind) => {
    expect(paymentDeadline(content, runKind)).toMatchObject({ status: 'unconfirmed', missing: ['dayKind', 'shift'], needsValidation: ['br.payroll.non-business-day-shift'] });
  });

  it('keeps the days the law gives for the open deadlines', () => {
    const rules = Object.fromEntries(content.deadlines.map(entry => [entry.runKind, { anchor: entry.anchor, rule: entry.rule }]));
    expect(rules.thirteenth_first).toEqual({ anchor: 'year_start', rule: { kind: 'day_of_month', day: 30, months: 10, dayKind: null, shift: null } });
    expect(rules.thirteenth_second).toEqual({ anchor: 'year_start', rule: { kind: 'day_of_month', day: 20, months: 11, dayKind: null, shift: null } });
    expect(rules.vacation).toEqual({ anchor: 'vacation_start', rule: { kind: 'relative', amount: 2, unit: 'calendar_days', direction: 'before', dayKind: null, shift: null } });
    expect(rules.termination).toEqual({ anchor: 'contract_end', rule: { kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after', dayKind: null, shift: null } });
  });

  it('answers none for a Run Kind without a statutory deadline', () => {
    expect(paymentDeadline(content, 'advance')).toEqual({ status: 'none' });
    expect(paymentDeadline(content, 'profit_sharing')).toEqual({ status: 'none' });
  });

  it('finds faults in a version: a Run Kind twice, an open part not named, no validation id', () => {
    const entry = content.deadlines[1]!;
    expect(checkPaymentDeadlines({ deadlines: [entry, entry] })).toEqual(['thirteenth_first: listed twice']);
    expect(checkPaymentDeadlines({ deadlines: [{ ...entry, unconfirmed: ['shift'] }] })).toEqual(['thirteenth_first: unconfirmed must name exactly the parts left null']);
    expect(checkPaymentDeadlines({ deadlines: [{ ...entry, needsValidation: [] }] })).toEqual(['thirteenth_first: an open part needs a needs-validation id']);
  });
});
