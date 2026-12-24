import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import {
  anchorOf, anchorsFor, answersEvent, appliesOn, calendarRule, counterpartyLabelKey, definitionLabelKey, monthOf, nominalDue, occurrencesFor, organizationTrigger, ruleProblem,
} from './definitions';

const d = (text: string) => LocalDate.parse(text);

describe('occurrences of a recurring definition', () => {
  it('generates the month itself for a monthly definition', () => {
    expect(occurrencesFor({ on: 'period', every: 'month' }, d('2026-10-17'))).toEqual([{ start: '2026-10-01', end: '2026-10-31', reference: '2026-10' }]);
  });

  it('generates the previous calendar year in its month for a yearly one, and nothing in other months', () => {
    const yearly = { on: 'period', every: 'year', month: 2 } as const;
    expect(occurrencesFor(yearly, d('2027-02-01'))).toEqual([{ start: '2026-01-01', end: '2026-12-31', reference: '2026' }]);
    expect(occurrencesFor(yearly, d('2027-03-01'))).toEqual([]);
    expect(occurrencesFor({ on: 'admission' }, d('2027-02-01'))).toEqual([]);
  });

  it('anchors on the fact date or a day of the period', () => {
    const period = monthOf(d('2026-10-05'));
    expect(anchorOf({ anchor: 'fact_date' }, { factDate: d('2026-10-05') })).toBe('2026-10-05');
    expect(anchorOf({ anchor: 'period_start' }, { period })).toBe('2026-10-01');
    expect(anchorOf({ anchor: 'period_end' }, { period })).toBe('2026-10-31');
    expect(anchorOf({ anchor: 'period_end' }, {})).toBeNull();
  });
});

describe('which facts a definition answers', () => {
  const admission = { trigger: { on: 'admission' } as const, appliesTo: ['employee'], variant: null };
  it('answers its event for the kinds it applies to', () => {
    expect(answersEvent(admission, { on: 'admission', kind: 'employee', variant: null })).toBe(true);
    expect(answersEvent(admission, { on: 'admission', kind: 'intern', variant: null })).toBe(false);
    expect(answersEvent(admission, { on: 'termination', kind: 'employee', variant: null })).toBe(false);
    // A run has no relationship kind: only a definition for every kind answers it.
    expect(answersEvent({ trigger: { on: 'run' }, appliesTo: [], variant: null }, { on: 'run', kind: null, variant: null })).toBe(true);
    expect(answersEvent({ ...admission, variant: 'preliminary' }, { on: 'admission', kind: 'employee', variant: null })).toBe(false);
  });

  it('applies an Organization definition to its Legal Entities in its active range', () => {
    const definition = { legalEntityIds: ['le-1'], activeFrom: d('2026-01-01'), activeUntil: d('2027-01-01') };
    expect(appliesOn(definition, 'le-1', d('2026-06-01'))).toBe(true);
    expect(appliesOn(definition, 'le-2', d('2026-06-01'))).toBe(false);
    expect(appliesOn(definition, 'le-1', d('2027-01-01'))).toBe(false);
    expect(appliesOn({ ...definition, legalEntityIds: [] }, 'le-2', d('2026-06-01'))).toBe(true);
  });

  it('turns an Organization trigger into a definition trigger with the anchors it allows', () => {
    expect(organizationTrigger('monthly', null)).toEqual({ on: 'period', every: 'month' });
    expect(organizationTrigger('yearly', 4)).toEqual({ on: 'period', every: 'year', month: 4 });
    expect(organizationTrigger('run', null)).toEqual({ on: 'run' });
    expect(anchorsFor('monthly')).toEqual(['period_start', 'period_end']);
    expect(anchorsFor('admission')).toEqual(['fact_date']);
  });
});

describe('deadline rules', () => {
  it('builds the calendar kernel rule and refuses what it could not evaluate', () => {
    expect(calendarRule({ kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' })).toEqual({ kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' });
    expect(ruleProblem({ kind: 'relative', amount: -1, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'none' })).toBe('rule_amount');
    expect(ruleProblem({ kind: 'day_of_month', day: 32, months: 1, dayKind: 'labour', shift: 'none' })).toBe('rule_day');
    expect(ruleProblem({ kind: 'last_business_day', months: 13, dayKind: 'labour' })).toBe('rule_months');
    expect(ruleProblem({ kind: 'last_business_day', months: 1, dayKind: 'labour' })).toBeNull();
  });

  it('gives the nominal day when the calendar cannot answer', () => {
    expect(nominalDue({ kind: 'relative', amount: 1, unit: 'calendar_days', direction: 'before', dayKind: 'labour', shift: 'none' }, d('2026-11-02'))).toBe('2026-11-01');
    expect(nominalDue({ kind: 'day_of_month', day: 31, months: 1, dayKind: 'banking', shift: 'none' }, d('2027-01-10'))).toBe('2027-02-28');
    expect(nominalDue({ kind: 'last_business_day', months: 2, dayKind: 'banking' }, d('2026-12-31'))).toBe('2027-02-28');
  });

  it('names a pack definition by its copy key and an Organization one by its own text', () => {
    expect(definitionLabelKey('br.admission_filing')).toBe('huvela.pack.br.obligations.definitions.admission_filing');
    expect(definitionLabelKey('org.inputs_to_accountant')).toBeNull();
    expect(counterpartyLabelKey('br.fgts_monthly', 'fgts')).toBe('huvela.pack.br.obligations.counterparties.fgts');
    expect(counterpartyLabelKey('org.inputs_to_accountant', 'Contábil Exemplo')).toBeNull();
  });
});
