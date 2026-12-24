/**
 * The Payroll Finding checks the `payroll` area registers itself: what each finds, its severity,
 * whether it may be waived, and the fingerprint a waiver is stored against. Pure: each check is
 * evaluated on a hand-made context.
 */
import { describe, expect, it } from 'vitest';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { Instant, LocalDate, fixedClock } from '../../../../kernel/time';
import type { PayElementView } from '../../../pay';
import type { RunView } from '../../runs/store';
import type { FindingContext } from '../ports';
import { baseFindingChecks } from './checks';

const id = (text: string) => text as Id;
const day = (text: string) => LocalDate.parse(text);
const ctxAt = (instant: string) => ({ clock: fixedClock(Instant.parse(instant)) }) as unknown as OperationContext;
const CTX = ctxAt('2026-11-20T12:00:00.000Z');

const run = {
  id: id('run'),
  state: 'open',
  runKind: 'regular',
  periodFrom: day('2026-11-01'),
  periodTo: day('2026-11-30'),
  cutOff: day('2026-11-25'),
  engagement: { engagementId: 'engagement', kind: 'external', processorName: 'Office' },
  changedSinceSubmission: [],
} as unknown as RunView;

const ana = { relationshipId: id('rel-ana'), personId: id('person-ana') };
const bia = { relationshipId: id('rel-bia'), personId: id('person-bia') };

const fact = (who: typeof ana, factType: string, rest: Partial<FindingContext['facts'][number]> = {}): FindingContext['facts'][number] => ({
  id: id(`fact-${who.relationshipId}-${factType}`),
  ...who,
  source: factType.split('.')[0]!,
  factType,
  qualifier: '',
  segmentFrom: null,
  segmentTo: null,
  valueCurrency: null,
  detail: {},
  ...rest,
});

const line = (who: typeof ana, elementId: string, rest: Partial<FindingContext['lines'][number]> = {}): FindingContext['lines'][number] => ({
  id: id(`line-${who.relationshipId}-${elementId}`),
  ...who,
  elementId: id(elementId),
  source: 'pay',
  entryId: null,
  quantity: null,
  valueAmount: null,
  valueCurrency: null,
  ...rest,
});

const element = (code: string, classification: PayElementView['classification']) => ({ id: id(code), code, classification }) as unknown as PayElementView;

const base = (): FindingContext => ({
  run,
  population: [ana, bia],
  facts: [
    fact(ana, 'people.employment', { detail: { start: '2020-01-02' } }),
    fact(ana, 'pay.base_segment', { segmentFrom: day('2026-11-01'), segmentTo: day('2026-11-30') }),
    fact(bia, 'people.employment', { detail: { start: '2026-11-10' } }),
    fact(bia, 'pay.base_segment', { segmentFrom: day('2026-11-10'), segmentTo: day('2026-11-30') }),
  ],
  lines: [line(ana, 'base_salary'), line(bia, 'base_salary')],
  elements: new Map([[id('base_salary'), element('base_salary', 'not_applicable')]]),
  classificationRequired: false,
  processorCodes: new Map([[id('base_salary'), '0001']]),
  readiness: new Map([['pay', { state: 'ready' }], ['people', { state: 'ready' }]]),
  unmapped: [],
  currency: 'BRL',
  changedSinceSubmission: [],
});

const check = (name: string) => {
  const found = baseFindingChecks.find(item => item.id === `payroll.${name}`);
  if (!found) throw new Error(`no check ${name}`);
  return found;
};

const keysOf = async (name: string, input: FindingContext, ctx = CTX) => (await check(name).evaluate(ctx, input)).map(item => item.key);

describe('a clean run', () => {
  it('has no finding at all', async () => {
    for (const item of baseFindingChecks) expect(await item.evaluate(ctxAt('2026-11-20T12:00:00.000Z'), base()), item.id).toEqual([]);
  });
});

describe('the checks that block and are never waivable', () => {
  it('names them', () => {
    expect(baseFindingChecks.filter(item => item.severity === 'block' && !item.waivable).map(item => item.id)).toEqual([
      'payroll.base_pay_unknown', 'payroll.classification_not_approved', 'payroll.unmapped_fact', 'payroll.currency_mismatch', 'payroll.duplicate_source_fact', 'payroll.changed_since_submission',
    ]);
  });

  it('finds a relationship without base pay', async () => {
    const input = { ...base(), facts: base().facts.filter(item => !(item.relationshipId === bia.relationshipId && item.factType === 'pay.base_segment')) };
    expect(await keysOf('base_pay_unknown', input)).toEqual(['payroll.base_pay_unknown:rel-bia']);
  });

  it('finds an element whose classification is not approved, only where the pack requires one', async () => {
    const proposed = { ...base(), classificationRequired: true, elements: new Map([[id('base_salary'), element('base_salary', { id: id('c1'), state: 'proposed' } as never)]]) };
    expect(await keysOf('classification_not_approved', proposed)).toEqual(['payroll.classification_not_approved:base_salary']);
    const missing = { ...base(), classificationRequired: true, elements: new Map([[id('base_salary'), element('base_salary', 'missing')]]) };
    expect(await keysOf('classification_not_approved', missing)).toEqual(['payroll.classification_not_approved:base_salary']);
    const approved = { ...base(), classificationRequired: true, elements: new Map([[id('base_salary'), element('base_salary', { id: id('c1'), state: 'approved' } as never)]]) };
    expect(await keysOf('classification_not_approved', approved)).toEqual([]);
    expect(await keysOf('classification_not_approved', { ...proposed, classificationRequired: false })).toEqual([]);
  });

  it('finds an unmapped fact, a currency mismatch, two sources for one fact and a change since submission', async () => {
    expect(await keysOf('unmapped_fact', { ...base(), unmapped: [{ ...ana, factType: 'time.overtime', qualifier: 'band_50' }, { ...bia, factType: 'time.overtime', qualifier: 'band_50' }] }))
      .toEqual(['payroll.unmapped_fact:time.overtime:band_50']);
    expect(await keysOf('currency_mismatch', { ...base(), lines: [line(ana, 'bonus', { valueAmount: '10.00', valueCurrency: 'EUR' })] })).toEqual(['payroll.currency_mismatch:rel-ana']);
    const twice = { ...base(), facts: [...base().facts, fact(ana, 'pay.base_segment', { source: 'compensation', segmentFrom: day('2026-11-01') })] };
    expect(await keysOf('duplicate_source_fact', twice)).toEqual(['payroll.duplicate_source_fact:rel-ana:pay.base_segment::2026-11-01']);
    expect(await keysOf('changed_since_submission', { ...base(), changedSinceSubmission: ['mapping', 'pay'] })).toEqual(['payroll.changed_since_submission']);
  });
});

describe('the checks that block and may be waived with a reason', () => {
  it('names them', () => {
    expect(baseFindingChecks.filter(item => item.severity === 'block' && item.waivable).map(item => item.id)).toEqual([
      'payroll.source_not_ready', 'payroll.missing_processor_code', 'payroll.segments_incomplete', 'payroll.after_cut_off',
    ]);
  });

  it('finds a source not ready, a missing Processor Code and a hire without base pay from its first day', async () => {
    expect(await keysOf('source_not_ready', { ...base(), readiness: new Map([['time', { state: 'not_ready', reasonKey: 'huvela.worktime.not_closed' }]]) })).toEqual(['payroll.source_not_ready:time']);
    expect(await keysOf('missing_processor_code', { ...base(), processorCodes: new Map() })).toEqual(['payroll.missing_processor_code:base_salary']);
    expect(await keysOf('missing_processor_code', { ...base(), processorCodes: new Map(), run: { ...run, engagement: { engagementId: null, kind: 'none', processorName: null } } })).toEqual([]);
    const late = { ...base(), facts: base().facts.map(item => (item.relationshipId === bia.relationshipId && item.factType === 'pay.base_segment' ? { ...item, segmentFrom: day('2026-11-15') } : item)) };
    expect(await keysOf('segments_incomplete', late)).toEqual(['payroll.segments_incomplete:rel-bia']);
  });

  it('finds an open regular run after its cut-off', async () => {
    expect(await keysOf('after_cut_off', base(), ctxAt('2026-11-26T12:00:00.000Z'))).toEqual(['payroll.after_cut_off']);
    expect(await keysOf('after_cut_off', { ...base(), run: { ...run, state: 'in_review' } }, ctxAt('2026-11-26T12:00:00.000Z'))).toEqual([]);
  });
});

describe('the warnings', () => {
  it('finds someone on the payroll with no input, and entries that look duplicated', async () => {
    expect(await keysOf('no_input', { ...base(), lines: [line(ana, 'base_salary')] })).toEqual(['payroll.no_input:rel-bia']);
    const twice = { ...base(), lines: [line(ana, 'bonus', { entryId: id('e1'), valueAmount: '100.0000' }), line(ana, 'bonus', { id: id('l2'), entryId: id('e2'), valueAmount: '100.0000' })] };
    const found = await check('duplicate_entries').evaluate(CTX, twice);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ relationshipId: ana.relationshipId, params: { count: 2 } });
    expect(baseFindingChecks.filter(item => item.severity === 'warn').every(item => item.waivable)).toBe(true);
  });
});

describe('the fingerprint', () => {
  it('stays while the facts stay, and changes with them, so a waiver lapses', async () => {
    const before = (await check('segments_incomplete').evaluate(CTX, { ...base(), facts: base().facts.map(item => (item.relationshipId === bia.relationshipId && item.factType === 'pay.base_segment' ? { ...item, segmentFrom: day('2026-11-15') } : item)) }))[0]!;
    const again = (await check('segments_incomplete').evaluate(CTX, { ...base(), facts: base().facts.map(item => (item.relationshipId === bia.relationshipId && item.factType === 'pay.base_segment' ? { ...item, segmentFrom: day('2026-11-15') } : item)) }))[0]!;
    const moved = (await check('segments_incomplete').evaluate(CTX, { ...base(), facts: base().facts.map(item => (item.relationshipId === bia.relationshipId && item.factType === 'pay.base_segment' ? { ...item, segmentFrom: day('2026-11-20') } : item)) }))[0]!;
    expect(again.fingerprint).toBe(before.fingerprint);
    expect(moved.key).toBe(before.key);
    expect(moved.fingerprint).not.toBe(before.fingerprint);
  });
});
