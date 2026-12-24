/**
 * The pure part of the obligations screens: the progress badge (a delivery without its receipt is a
 * weaker, warning state and never green; only a fulfilled Obligation is), the urgency badge (an
 * icon beside the colour), the actions an Obligation allows, the worklist's query, and the bodies
 * the delivery, filer and definition forms send.
 */
import { describe, expect, it } from 'vitest';
import {
  type DefinitionView, definitionFormInput, definitionFormSchema, definitionFormState, definitionName, filerFormInput, ruleText, triggerText,
} from '../../app/areas/obligations/definitions/types';
import pt from '../../i18n/locales/pt-br/obligations-definitions.json';
import {
  type ObligationRow, actionsOf, activeFilters, attemptFormInput, attemptFormSchema, attemptFormState, defaultFilters, obligationTitle, progressBadge, subjectText,
  urgencyBadge, worklistQuery,
} from '../../app/areas/obligations/register/types';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key}${JSON.stringify(params)}` : key);

const row = (extra: Partial<ObligationRow> = {}): ObligationRow => ({
  id: 'obligation-1',
  definitionCode: 'br.admission_filing',
  definitionSource: 'pack',
  labelKey: 'huvela.pack.br.obligations.definitions.admission_filing',
  name: null,
  kind: 'filing',
  family: 'esocial',
  counterparty: 'esocial',
  counterpartyKey: 'huvela.pack.br.obligations.counterparties.esocial',
  eventType: 'S-2200',
  filingFamily: 'non_periodic',
  legalEntityId: 'entity-1',
  personId: 'person-1',
  relationshipId: 'relationship-1',
  personName: 'Ana Ribeiro',
  factDate: '2026-11-03',
  periodReference: null,
  params: {},
  dueOn: '2026-11-02',
  leadDays: 2,
  urgency: 'upcoming',
  state: 'open',
  deliverer: 'processor',
  completion: 'receipt',
  waivable: false,
  evidence: null,
  deliveredOn: null,
  daysLate: null,
  decisionNeeded: false,
  closedReason: null,
  stale: false,
  hidden: [],
  version: 1,
  ...extra,
});

describe('the progress of an Obligation', () => {
  it('tells a delivery without its receipt from one with the receipt, and paints only a fulfilled one green', () => {
    expect(progressBadge(row({ state: 'delivered', evidence: 'claimed' }))).toMatchObject({ key: 'delivered_without_receipt', color: 'warning' });
    expect(progressBadge(row({ state: 'delivered', evidence: 'claimed', completion: 'document' }))).toMatchObject({ key: 'delivered_evidence_missing', color: 'warning' });
    expect(progressBadge(row({ state: 'fulfilled', evidence: 'receipt' }))).toMatchObject({ key: 'evidence_received', color: 'success' });
    expect(progressBadge(row({ state: 'fulfilled', evidence: 'claimed', completion: 'none' }))).toMatchObject({ key: 'fulfilled', color: 'success' });
    expect(progressBadge(row({ state: 'open' })).color).not.toBe('success');
  });

  it('asks for a decision before anything else', () => {
    expect(progressBadge(row({ state: 'delivered', decisionNeeded: true })).key).toBe('decision_needed');
  });

  it('pairs every colour with an icon', () => {
    for (const urgency of ['upcoming', 'due_soon', 'due_today', 'overdue', 'closed'] as const) expect(urgencyBadge(urgency).icon).toMatch(/^i-lucide-/);
    for (const state of ['open', 'delivered', 'fulfilled', 'returned', 'not_applicable', 'waived', 'cancelled'] as const) expect(progressBadge(row({ state })).icon).toMatch(/^i-lucide-/);
  });
});

describe('the words and actions of an Obligation', () => {
  it('names it by the pack\'s copy or the Organization\'s text, and says hidden for a Person the viewer cannot see', () => {
    expect(obligationTitle(row(), t)).toBe('huvela.pack.br.obligations.definitions.admission_filing');
    expect(obligationTitle(row({ labelKey: null, name: 'Relatório ao sindicato' }), t)).toBe('Relatório ao sindicato');
    expect(subjectText(row({ personName: null }), t)).toBe('huvela.obligations.register.row.person_hidden');
    expect(subjectText(row({ personId: null, periodReference: '2026-10' }), t)).toBe('huvela.obligations.register.row.period{"period":"2026-10"}');
  });

  it('lets a live one be delivered, one with nothing delivered be found not to apply, and only a waivable one be waived', () => {
    expect(actionsOf(row())).toEqual({ deliver: true, notApplicable: true, waive: false, decide: false });
    expect(actionsOf(row({ state: 'delivered', waivable: true }))).toEqual({ deliver: true, notApplicable: false, waive: true, decide: false });
    expect(actionsOf(row({ state: 'fulfilled', waivable: true }))).toEqual({ deliver: false, notApplicable: false, waive: false, decide: false });
  });
});

describe('the worklist\'s query', () => {
  it('sends only the filters that are set, and counts them', () => {
    expect(worklistQuery(defaultFilters())).toEqual({ legalEntityIds: undefined, families: undefined, states: undefined, includeClosed: undefined, urgency: undefined, kind: undefined });
    const filters = { legalEntityId: 'entity-1', family: 'fgts', state: 'all' as const, urgency: 'overdue' as const, kind: 'duty' as const };
    expect(worklistQuery(filters)).toEqual({ legalEntityIds: 'entity-1', families: 'fgts', states: undefined, includeClosed: 'true', urgency: 'overdue', kind: 'duty' });
    expect(worklistQuery({ ...filters, state: 'delivered' }).states).toBe('delivered');
    expect(activeFilters(defaultFilters())).toBe(0);
    expect(activeFilters(filters)).toBe(5);
  });
});

describe('the delivery form', () => {
  it('asks for the receipt\'s reference with the receipt level, and sends no receipt on someone\'s word', () => {
    const state = attemptFormState('2026-11-14');
    expect(attemptFormSchema.safeParse({ ...state, level: 'receipt' }).success).toBe(false);
    expect(attemptFormSchema.safeParse({ ...state, level: 'receipt', receipt: '1.2.202611.0001' }).success).toBe(true);
    expect(attemptFormInput({ ...state, receipt: 'ignored', note: '  ' })).toEqual({ level: 'claimed', deliveredOn: '2026-11-14', receipt: null, onBehalfOf: null, note: null });
  });
});

describe('the settings forms', () => {
  it('reports localized field errors when a blank definition is submitted', () => {
    const errors = pt.huvela.obligations.definitions.errors;
    const translate = (key: string) => errors[key.split('.').at(-1) as keyof typeof errors] ?? key;
    const state = definitionFormState('2026-11-14', null);
    const result = definitionFormSchema(translate).safeParse({ ...state, name: '', code: '', counterparty: '' });
    expect(result.error?.issues.map(issue => [issue.path[0], issue.message])).toEqual([
      ['code', errors.code], ['name', errors.name], ['counterparty', errors.counterparty],
    ]);
  });

  it('sends who files a Filing Family from a date', () => {
    expect(filerFormInput({ filer: 'huvela', from: '2026-12-01', reason: '' }, 'entity-1', 'non_periodic'))
      .toEqual({ legalEntityId: 'entity-1', filingFamily: 'non_periodic', filer: 'huvela', from: '2026-12-01', reason: null });
  });

  it('round-trips an Organization definition through the form, keeping an anchor its trigger allows', () => {
    const definition: DefinitionView = {
      id: 'definition-1',
      code: 'org.union_report',
      source: 'organization',
      labelKey: null,
      name: 'Relatório ao sindicato',
      family: 'organization',
      kind: 'duty',
      eventType: null,
      filingFamily: null,
      counterparty: 'Sindicato',
      counterpartyKey: null,
      trigger: { on: 'period', every: 'year', month: 3 },
      anchor: 'period_end',
      rule: { kind: 'day_of_month', day: 15, months: 1, dayKind: 'labour', shift: 'earlier' },
      leadDays: 10,
      completion: 'document',
      deliverer: 'employer',
      waivable: true,
      legalReference: null,
      researchReference: null,
      unconfirmed: null,
      legalEntityIds: ['entity-1'],
      activeFrom: '2026-01-01',
      activeUntil: null,
      version: 2,
    };
    const state = definitionFormState('2026-11-14', definition);
    expect(state).toMatchObject({ code: 'union_report', trigger: 'yearly', recurrenceMonth: 3, ruleKind: 'day_of_month', day: 15, months: 1, shift: 'earlier' });
    const body = definitionFormInput(state, definition.legalEntityIds);
    expect(body).toMatchObject({ trigger: 'yearly', recurrenceMonth: 3, anchor: 'period_end', rule: definition.rule, activeUntil: null });
    expect(definitionFormInput({ ...state, trigger: 'admission' }, ['entity-1'])).toMatchObject({ anchor: 'fact_date', recurrenceMonth: null });
    expect(definitionName(definition, t)).toBe('Relatório ao sindicato');
    expect(triggerText(definition.trigger, t)).toBe('huvela.obligations.definitions.triggers.yearly_in{"month":"huvela.obligations.definitions.months.3"}');
    expect(ruleText({ kind: 'relative', amount: 0, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' }, 'fact_date', t))
      .toBe('huvela.obligations.definitions.rules.on.fact_date{"days":"huvela.obligations.definitions.day_kinds.labour"}');
  });
});
