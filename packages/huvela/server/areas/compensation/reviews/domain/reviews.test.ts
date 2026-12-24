import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { annualise, consumption, fundPool, meterOf, overBudgetOutcome, rollUp } from './budget';
import { type CandidateFacts, DEFAULT_ELIGIBILITY, eligibilityProblem, evaluateEligibility, prorationOf, wholeMonths } from './eligibility';
import { type GuidelineMatrix, columnOf, componentsProblem, flagsOf, guidelineFor, increasePercent, matrixProblem, resolveNewPay } from './guidance';
import { type BudgetUnitNode, hierarchyProblem, packageFacts, placeParticipant, splitForDeciders, subtreeOf } from './hierarchy';
import { renderLetter } from './letter';
import { reconcile } from './reconcile';

const id = (name: string) => name as Id;
const day = (text: string) => LocalDate.parse(text);

describe('budget arithmetic', () => {
  it('annualises, consumes the annualised difference and funds a pool from eligible pay or an amount', () => {
    expect(annualise('3000.00', 'monthly')).toBe('36000.00');
    expect(annualise('20.50', 'hourly')).toBe('42640.00');
    expect(annualise('100.00', 'daily')).toBeNull();
    expect(consumption('3000.00', '3150.00', 'monthly')).toBe('1800.00');
    expect(consumption('3000.00', '2900.00', 'monthly')).toBe('-1200.00');
    expect(fundPool({ method: 'percent_of_eligible_pay', percent: '4', amount: null, eligibleAnnualPay: ['36000.00', '60000.00'] })).toBe('3840.00');
    expect(fundPool({ method: 'amount', percent: null, amount: '5000', eligibleAnnualPay: ['36000.00'] })).toBe('5000.00');
    expect(fundPool({ method: 'sum_of_guideline_targets', percent: null, amount: null, eligibleAnnualPay: ['36000', '60000'], guidelineTargets: ['540.00', '2400.00'] })).toBe('2940.00');
  });

  it('meters proposed, reserved and committed amounts, ignores excluded rows and says when the pool is over', () => {
    const meter = meterOf('3000.00', [
      { consumption: '1200.00', stage: 'proposed' },
      { consumption: '800.00', stage: 'reserved' },
      { consumption: '600.00', stage: 'committed' },
      { consumption: '5000.00', stage: 'excluded' },
    ]);
    expect(meter).toEqual({ authorised: '3000.00', proposed: '2600.00', reserved: '800.00', committed: '600.00', remaining: '400.00', ratio: '0.8667', over: false });
    const over = meterOf('1000.00', [{ consumption: '1200.00', stage: 'proposed' }]);
    expect(over).toMatchObject({ remaining: '-200.00', over: true });
    expect(overBudgetOutcome('warn', over)).toBe('warn');
    expect(overBudgetOutcome('require_exception_stage', over)).toBe('exception');
    expect(overBudgetOutcome('block', over)).toBe('block');
    expect(overBudgetOutcome('block', meter)).toBe('within');
    expect(meterOf('0.00', []).ratio).toBeNull();
  });

  it('rolls pools up the budget-unit tree, per currency', () => {
    const units = [{ id: id('root'), parentId: null }, { id: id('ops'), parentId: id('root') }, { id: id('plant'), parentId: id('ops') }, { id: id('sales'), parentId: id('root') }];
    const pools = [
      { budgetUnitId: id('plant'), currency: 'BRL', meter: meterOf('1000.00', [{ consumption: '400.00', stage: 'proposed' }]) },
      { budgetUnitId: id('ops'), currency: 'BRL', meter: meterOf('500.00', []) },
      { budgetUnitId: id('sales'), currency: 'EUR', meter: meterOf('300.00', [{ consumption: '350.00', stage: 'proposed' }]) },
    ];
    const rolled = rollUp(units, pools);
    expect(rolled.get(id('plant'))?.get('BRL')).toMatchObject({ authorised: '1000.00', proposed: '400.00' });
    expect(rolled.get(id('ops'))?.get('BRL')).toMatchObject({ authorised: '1500.00', proposed: '400.00' });
    expect(rolled.get(id('root'))?.get('BRL')).toMatchObject({ authorised: '1500.00' });
    expect(rolled.get(id('root'))?.get('EUR')).toMatchObject({ authorised: '300.00', over: true });
    expect(rolled.get(id('sales'))?.has('BRL')).toBe(false);
  });
});

const facts = (overrides: Partial<CandidateFacts> = {}): CandidateFacts => ({
  relationshipId: id('rel'),
  legalEntityId: id('le'),
  kind: 'employee',
  start: day('2023-01-10'),
  end: null,
  serviceFrom: day('2023-01-10'),
  establishmentId: id('sp'),
  unitLine: [id('production'), id('plant'), id('group')],
  ...overrides,
});
const context = { scope: [id('le')], effectiveDate: day('2026-03-01') };

describe('eligibility and proration', () => {
  it('says every predicate that leaves someone out, and named exceptions win', () => {
    const rules = { ...DEFAULT_ELIGIBILITY, unitIds: [id('plant')], hiredOnOrBefore: day('2025-10-01'), minimumTenureMonths: 6 };
    expect(evaluateEligibility(rules, facts(), context)).toEqual({ relationshipId: 'rel', eligible: true, reasons: [], note: null });
    expect(evaluateEligibility(rules, facts({ kind: 'intern', start: day('2025-12-01'), serviceFrom: day('2025-12-01'), unitLine: [id('sales')] }), context).reasons)
      .toEqual(['kind', 'unit', 'hired_after_cutoff', 'tenure']);
    expect(evaluateEligibility(rules, facts({ end: day('2026-02-15') }), context).reasons).toEqual(['ended']);
    expect(evaluateEligibility(rules, facts({ legalEntityId: id('other') }), context).reasons).toEqual(['legal_entity']);
    const named = { ...rules, includes: [{ relationshipId: id('rel'), reason: 'Retorno de licença' }] };
    expect(evaluateEligibility(named, facts({ kind: 'intern' }), context)).toMatchObject({ eligible: true, reasons: ['included'], note: 'Retorno de licença' });
    const excluded = { ...rules, excludes: [{ relationshipId: id('rel'), reason: 'Promovido em janeiro' }] };
    expect(evaluateEligibility(excluded, facts(), context)).toMatchObject({ eligible: false, reasons: ['excluded'] });
    expect(eligibilityProblem({ ...rules, includes: [{ relationshipId: id('rel'), reason: ' ' }] })).toMatchObject({ rule: 'reason_required' });
    expect(eligibilityProblem({ ...rules, kinds: [] })).toMatchObject({ rule: 'kinds_required' });
    expect(eligibilityProblem({ ...rules, includes: [{ relationshipId: id('rel'), reason: 'a' }], excludes: [{ relationshipId: id('rel'), reason: 'b' }] })).toMatchObject({ rule: 'included_and_excluded' });
  });

  it('counts whole months and prorates by months of service in the period', () => {
    expect(wholeMonths(day('2025-01-15'), day('2025-07-14'))).toBe(5);
    expect(wholeMonths(day('2025-01-15'), day('2025-07-15'))).toBe(6);
    const period = { from: day('2025-01-01'), to: day('2025-12-31') };
    expect(prorationOf({ start: day('2020-05-01'), end: null }, period)).toBe('1.0000');
    expect(prorationOf({ start: day('2025-07-01'), end: null }, period)).toBe('0.5000');
    expect(prorationOf({ start: day('2026-01-10'), end: null }, period)).toBe('0.0000');
  });
});

const matrix: GuidelineMatrix = {
  mode: 'justify',
  bands: [{ code: 'exceeds', label: 'Supera' }, { code: 'meets', label: 'Atende' }, { code: 'unrated', label: 'Sem avaliação' }],
  positionBreaks: ['0.5'],
  cells: [
    { band: 'exceeds', column: 0, min: '4', target: '6', max: '8' },
    { band: 'exceeds', column: 1, min: '3', target: '4', max: '5' },
    { band: 'meets', column: 0, min: '2', target: '4', max: '5' },
    { band: 'unrated', column: 0, min: '0', target: '3', max: '4' },
  ],
};

describe('guidance from the matrix', () => {
  it('finds the cell from the band and the Range Position, unrated without a signal, and prorates the target', () => {
    expect(columnOf(['0.5'], '0.4999')).toBe(0);
    expect(columnOf(['0.5'], '0.5')).toBe(1);
    expect(columnOf(['0.5'], null)).toBeNull();
    expect(columnOf([], null)).toBe(0);
    expect(guidelineFor(matrix, { band: 'exceeds', rangePosition: '0.7', proration: '1' })).toEqual({ row: 'exceeds', column: 1, cell: { min: '3', target: '4', max: '5' }, proratedTarget: '4.00' });
    expect(guidelineFor(matrix, { band: null, rangePosition: '0.2', proration: '0.5' })).toMatchObject({ row: 'unrated', cell: { target: '3' }, proratedTarget: '1.50' });
    expect(guidelineFor(matrix, { band: 'meets', rangePosition: '0.9', proration: '1' })).toMatchObject({ cell: null, proratedTarget: null });
    expect(guidelineFor(matrix, { band: 'meets', rangePosition: null, proration: '1' })).toMatchObject({ column: null, cell: null });
  });

  it('checks a matrix: an unrated row when bands exist, ascending breaks, ordered cells', () => {
    expect(matrixProblem(matrix)).toBeNull();
    expect(matrixProblem({ ...matrix, bands: matrix.bands.slice(0, 2) })).toMatchObject({ rule: 'unrated_required' });
    expect(matrixProblem({ ...matrix, positionBreaks: ['0.6', '0.5'] })).toMatchObject({ rule: 'breaks_ascending' });
    expect(matrixProblem({ ...matrix, cells: [{ band: 'meets', column: 0, min: '5', target: '4', max: '6' }] })).toMatchObject({ rule: 'cell_order' });
    expect(matrixProblem({ ...matrix, cells: [{ band: 'great', column: 0, min: '1', target: '2', max: '3' }] })).toMatchObject({ rule: 'cell_band' });
  });

  it('resolves components to one absolute new pay and its increase', () => {
    expect(resolveNewPay('3000.00', { merit: '3.5', adjustment: '1' })).toBe('3135.00');
    expect(resolveNewPay('2333.33', { merit: '3' })).toBe('2403.33');
    expect(increasePercent('3000.00', '3135.00')).toBe('4.50');
    expect(componentsProblem({ merit: '3' }, ['merit'])).toBeNull();
    expect(componentsProblem({ promotion: '10' }, ['merit'])).toMatchObject({ rule: 'component_not_in_review' });
    expect(componentsProblem({ merit: 'x' }, ['merit'])).toMatchObject({ rule: 'component_format' });
    expect(componentsProblem({ merit: '150' }, ['merit'])).toMatchObject({ rule: 'component_range' });
  });

  it('flags a row and asks a justification outside the guideline and below the target on protected leave', () => {
    const guideline = guidelineFor(matrix, { band: 'meets', rangePosition: '0.1', proration: '1' });
    const base = { guideline, mode: 'justify' as const, justification: null, rangeWarnings: [], basisChanged: false, protectedLeave: false, reviewRequested: false, signalContested: false };
    expect(flagsOf({ ...base, components: { merit: '3' } })).toEqual({ flags: [], errors: [] });
    expect(flagsOf({ ...base, components: { merit: '7' } })).toEqual({ flags: ['outside_guideline'], errors: ['justification_outside_guideline'] });
    expect(flagsOf({ ...base, components: { merit: '7' }, justification: 'Escopo ampliado' }).errors).toEqual([]);
    expect(flagsOf({ ...base, mode: 'reference', components: { merit: '7' } }).errors).toEqual([]);
    expect(flagsOf({ ...base, components: { merit: '2' }, protectedLeave: true })).toEqual({ flags: ['protected_leave'], errors: ['justification_protected_leave'] });
    expect(flagsOf({ ...base, components: { merit: '3' }, rangeWarnings: ['above_maximum'], basisChanged: true, reviewRequested: true, signalContested: true }).flags)
      .toEqual(['above_maximum', 'basis_changed', 'review_requested', 'signal_contested']);
  });
});

describe('the planning hierarchy and packages', () => {
  const units: BudgetUnitNode[] = [
    { id: id('root'), parentId: null, unitId: id('group'), plannerPersonId: id('ceo') },
    { id: id('plant'), parentId: id('root'), unitId: id('plant'), plannerPersonId: id('director') },
    { id: id('production'), parentId: id('plant'), unitId: id('production'), plannerPersonId: id('coordinator') },
  ];

  it('places a row at the nearest planned unit, moves a planner\'s own row upward and leaves the root\'s to compensation', () => {
    expect(placeParticipant(units, { personId: id('operator'), unitLine: [id('production'), id('plant'), id('group')] })).toEqual({ budgetUnitId: 'production', routedUpward: false, plannedByCompensation: false });
    expect(placeParticipant(units, { personId: id('coordinator'), unitLine: [id('production'), id('plant'), id('group')] })).toEqual({ budgetUnitId: 'plant', routedUpward: true, plannedByCompensation: false });
    expect(placeParticipant(units, { personId: id('ceo'), unitLine: [id('group')] })).toEqual({ budgetUnitId: 'root', routedUpward: true, plannedByCompensation: true });
    expect(placeParticipant(units, { personId: id('analyst'), unitLine: [id('sales')] })).toMatchObject({ budgetUnitId: 'root' });
    expect(placeParticipant([], { personId: id('analyst'), unitLine: [] })).toBeNull();
    expect([...subtreeOf(units, id('plant'))].sort()).toEqual(['plant', 'production']);
    expect(hierarchyProblem(units)).toBeNull();
    expect(hierarchyProblem([{ ...units[0]!, parentId: id('plant') }, units[1]!])).toBe('budget_unit_cycle');
    expect(hierarchyProblem([])).toBe('budget_units_required');
  });

  it('exports the route facts and splits the rows of the deciders into their own package', () => {
    const rows = [
      { personId: id('a'), increasePercent: '4.50', flags: [], promotion: false },
      { personId: id('b'), increasePercent: '12.00', flags: ['above_maximum' as const], promotion: true },
      { personId: id('c'), increasePercent: null, flags: ['outside_guideline' as const], promotion: false },
    ];
    expect(packageFacts(rows, true)).toEqual({ budget_exceeded: true, exception_count: 2, any_above_max: true, any_below_min: false, max_increase_percent: 12, promotion_count: 1 });
    const split = splitForDeciders(rows, new Set([id('b')]));
    expect(split.ordinary.map(row => row.personId)).toEqual(['a', 'c']);
    expect(split.deciders.map(row => row.personId)).toEqual(['b']);
  });
});

describe('reconciliation of the frozen population', () => {
  it('lists terminations, transfers, Job and unit changes and new eligible hires, and nothing else', () => {
    const frozen = [
      { relationshipId: id('stays'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1') },
      { relationshipId: id('left'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1') },
      { relationshipId: id('ending'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1') },
      { relationshipId: id('moved'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1') },
    ];
    const current = [
      { relationshipId: id('stays'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1'), end: null },
      { relationshipId: id('ending'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1'), end: day('2026-02-01') },
      { relationshipId: id('moved'), legalEntityId: id('le2'), jobId: id('j2'), unitId: id('u2'), end: null },
      { relationshipId: id('hired'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1'), end: null },
      { relationshipId: id('ineligible'), legalEntityId: id('le'), jobId: id('j1'), unitId: id('u1'), end: null },
    ];
    expect(reconcile({ frozen, current, eligibleNow: new Set([id('stays'), id('hired')]), effectiveDate: day('2026-03-01') })).toEqual([
      { relationshipId: 'left', kind: 'terminated' },
      { relationshipId: 'ending', kind: 'terminated' },
      { relationshipId: 'moved', kind: 'entity_transfer' },
      { relationshipId: 'moved', kind: 'job_change' },
      { relationshipId: 'moved', kind: 'unit_change' },
      { relationshipId: 'hired', kind: 'new_hire' },
    ]);
  });
});

describe('the Compensation Letter', () => {
  it('renders escaped HTML with the range only when given', () => {
    const html = renderLetter({
      personName: 'Ana <Prado>', reviewName: 'Mérito 2026', effectiveDate: '2026-03-01', currency: 'BRL', currentPay: '3000.00', newPay: '3135.00',
      increasePercent: '4.50', jobTitle: 'Operadora', newJobTitle: null, range: null,
    }, 'pt-br');
    expect(html).toContain('Ana &lt;Prado&gt;');
    expect(html).toContain('BRL 3135.00');
    expect(html).not.toContain('Faixa salarial');
    expect(renderLetter({
      personName: 'Ana', reviewName: 'Merit', effectiveDate: '2026-03-01', currency: 'EUR', currentPay: '1', newPay: '2', increasePercent: null, jobTitle: null, newJobTitle: null,
      range: { min: '1', max: '3' },
    }, 'en')).toContain('Pay range of your job');
  });
});
