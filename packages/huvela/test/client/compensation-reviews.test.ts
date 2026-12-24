/**
 * The pure part of the compensation review screens: the worksheet's live new pay, budget effect and
 * meter, which rows a planner may edit, the review's next step, and the route input of the review
 * form (which keeps what the form does not edit).
 */
import { describe, expect, it } from 'vitest';
import {
  type Meter, type ReviewDetail, type ReviewRowView, type WorksheetView, canEditRow, componentsOf, formStateOf, increaseOf, isPercent, meterNumbers, nextStep,
  previewConsumption, previewNewPay, reviewInputOf, withDrafts,
} from '../../app/areas/compensation/reviews/model';

const meter: Meter = { authorised: '1000.00', proposed: '600.00', reserved: '0.00', committed: '0.00', remaining: '400.00', ratio: '0.6000', over: false };

const row = (overrides: Partial<ReviewRowView> = {}): ReviewRowView => ({
  id: 'r1',
  reviewId: 'rev',
  relationshipId: 'rel1',
  personId: 'p1',
  legalEntityId: 'le',
  name: 'Ana',
  budgetUnitId: 'u1',
  routedUpward: false,
  plannedByCompensation: false,
  currency: 'BRL',
  proration: '1.0000',
  state: 'included',
  exclusionReason: null,
  landing: 'pending',
  landingNote: null,
  baseline: { amount: '3000.00', currency: 'BRL', payUnit: 'monthly', referencePay: '3000.00', rangePosition: '0.5', gradeCode: 'G3', unavailable: null },
  components: null,
  newAmount: null,
  revision: 0,
  packageId: null,
  movementId: null,
  communicatedAt: null,
  version: 1,
  hidden: [],
  ...overrides,
});

const sheet = (state: 'open' | 'submitted' | 'returned' | 'accepted', own = true): WorksheetView => ({
  review: { id: 'rev', name: 'Mérito', state: 'planning', periodFrom: '2026-01-01', periodTo: '2026-12-31', effectiveDate: '2027-01-01', releaseDate: '2026-12-20', legalEntityIds: ['le'], participants: 1, version: 2, components: ['merit'], matrix: { mode: 'reference', bands: [], positionBreaks: [], cells: [] }, signalSource: 'none', overBudget: 'warn' },
  budgetUnits: [{ id: 'u1', parentId: null, name: 'Produção', unitId: null, plannerPersonId: 'pl', plannerName: 'Adriana', sheet: { id: 's1', state, returnNote: null, version: 1 }, pools: [], rollUp: [], rows: 1 }],
  ownUnitIds: own ? ['u1'] : [],
  rows: [],
  goals: { status: 'unsupported' },
});

describe('the worksheet\'s live figures', () => {
  it('resolves components to a new pay and an annualised budget effect as the server does', () => {
    expect(previewNewPay('3000.00', { merit: '3.5', adjustment: '1' })).toBe('3135.00');
    expect(previewConsumption('3000.00', '3135.00', 'monthly')).toBe('1620.00');
    expect(previewConsumption('20.00', '21.00', 'hourly')).toBe('2080.00');
    expect(previewConsumption('20.00', '21.00', 'daily')).toBeNull();
    expect(increaseOf('3000.00', '3135.00')).toBe('4.50');
    expect(increaseOf(null, '1')).toBeNull();
    expect(componentsOf({ merit: ' 3 ', adjustment: '' })).toEqual({ merit: '3' });
    expect(isPercent('3.25')).toBe(true);
    expect(isPercent('')).toBe(true);
    expect(isPercent('3,5')).toBe(false);
  });

  it('recomputes the meter with unsaved cells and says when it goes over', () => {
    expect(withDrafts(meter, [{ before: '100.00', after: '300.00' }])).toMatchObject({ proposed: '800.00', remaining: '200.00', over: false });
    expect(withDrafts(meter, [{ before: null, after: '500.00' }])).toMatchObject({ proposed: '1100.00', remaining: '-100.00', over: true });
    expect(meterNumbers(meter)).toEqual({ used: 600, limit: 1000 });
  });

  it('lets a planner edit their open or returned sheet, the planner above a submitted one, and nobody a hidden or compensation\'s row', () => {
    const editable = row({ newAmount: null });
    expect(canEditRow(sheet('open'), editable)).toBe(true);
    expect(canEditRow(sheet('returned'), editable)).toBe(true);
    expect(canEditRow(sheet('submitted'), editable)).toBe(false);
    expect(canEditRow(sheet('submitted', false), editable)).toBe(true);
    expect(canEditRow(sheet('accepted', false), editable)).toBe(false);
    expect(canEditRow(sheet('open'), row({ plannedByCompensation: true }))).toBe(false);
    const hidden = row();
    delete (hidden as { newAmount?: string | null }).newAmount;
    expect(canEditRow(sheet('open'), hidden)).toBe(false);
  });
});

const detail = (overrides: Partial<ReviewDetail> = {}): ReviewDetail => ({
  id: 'rev',
  name: 'Mérito',
  state: 'draft',
  periodFrom: '2026-01-01',
  periodTo: '2026-12-31',
  effectiveDate: '2027-01-01',
  releaseDate: '2026-12-20',
  legalEntityIds: ['le'],
  participants: 0,
  version: 3,
  components: ['merit'],
  eligibility: { kinds: ['employee'], legalEntityIds: [], establishmentIds: [], unitIds: ['unit'], hiredOnOrBefore: null, minimumTenureMonths: 6, includes: [], excludes: [{ relationshipId: 'rel9', reason: 'Diretoria' }] },
  matrix: { mode: 'justify', bands: [], positionBreaks: [], cells: [{ band: '*', column: 0, min: '2', target: '3', max: '5' }] },
  signalSource: 'none',
  funding: { method: 'percent_of_eligible_pay', percent: '3', amounts: [] },
  settings: { overBudget: 'warn', noChangeMessage: false },
  budgetUnits: [],
  packages: [],
  landing: {},
  items: [],
  ...overrides,
});

describe('the review page', () => {
  it('names the next step of each state', () => {
    expect(nextStep(detail())).toBe('launch');
    expect(nextStep(detail({ state: 'calibration' }))).toBe('package');
    expect(nextStep(detail({ state: 'approved', landing: { ready: 2 } }))).toBe('release');
    expect(nextStep(detail({ state: 'approved', landing: { landed: 5 } }))).toBe('close');
    expect(nextStep(detail({ state: 'approved', landing: { stale: 1, landed: 4 } }))).toBeNull();
    expect(nextStep(detail({ state: 'closed' }))).toBeNull();
  });

  it('round-trips the form and keeps the named exclusions and the units it does not edit', () => {
    const saved = detail();
    const state = formStateOf(saved);
    expect(state).toMatchObject({ minimumTenureMonths: '6', guidelineTarget: '3', unitIds: ['unit'] });
    const input = reviewInputOf(state, [{ id: 'u1', parentId: null, name: 'Produção', unitId: null, plannerPersonId: 'p1' }], saved);
    expect(input).toMatchObject({
      eligibility: { kinds: ['employee'], minimumTenureMonths: 6, excludes: [{ relationshipId: 'rel9', reason: 'Diretoria' }] },
      matrix: { mode: 'justify', cells: [{ band: '*', column: 0, min: '2', target: '3', max: '5' }] },
      funding: { method: 'percent_of_eligible_pay', percent: '3' },
      budgetUnits: [{ id: 'u1', plannerPersonId: 'p1' }],
    });
    expect(reviewInputOf(state, [{ id: 'u1', parentId: null, name: 'Produção', unitId: null, plannerPersonId: null }])).toBeNull();
  });
});
