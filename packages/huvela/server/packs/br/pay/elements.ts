/**
 * The Brazil pack's implementation of the `pay.elements` port (the natures and incidences of the
 * starter set are the essential eSocial codes of Tabela 03, not legal advice).
 *
 * - A run that uses an element without an approved classification cannot be approved.
 * - The starter set: every classification lands `proposed`, labelled "validate with whoever
 *   processes your payroll". Natures appear only where they are confirmed; the
 *   incidence codes likewise (the consigned credit: CP `00`, IRRF `9`, FGTS
 *   `31`; the 13th salary's FGTS incidence `12`). Every other field is empty and named in
 *   `needsSpecialist`, for a specialist to fill.
 * - Validation reads the Statutory Datasets on the classification's date: the nature must be
 *   a code of Tabela 03 in force (`pay.element-natures`), each incidence a code of its list
 *   (`pay.social-security-incidences`, `pay.income-tax-incidences`, `pay.fgts-incidences`), and the
 *   insured-only social security codes 15 and 16 only on a nature whose column allows them.
 */
import { type ClassificationData, type ClassificationTables, type ElementIssue, type PayElementsPort, type StarterElement, payElementsPort } from '../../../areas/pay/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';
import { type ElementNature, type ElementNaturesContent, type IncidenceCodesContent, codeOn } from './domain/tables';

const KEY = 'huvela.pack.br.pay.elements';
const INCIDENCES = ['socialSecurity', 'incomeTax', 'fgts'] as const;

type Incidences = Partial<Record<(typeof INCIDENCES)[number], string>>;

/** A classification of the pack: the nature and the incidence codes the document states, nothing else. */
function classification(nature: string | null, incidences: Incidences = {}): { classification: ClassificationData; needsSpecialist: string[] } {
  const needs = [
    ...(nature ? [] : ['nature']),
    ...INCIDENCES.filter(item => incidences[item] === undefined).map(item => `incidences.${item}`),
    'rubricTable',
  ];
  return {
    classification: {
      nature,
      incidences: { socialSecurity: incidences.socialSecurity ?? null, incomeTax: incidences.incomeTax ?? null, fgts: incidences.fgts ?? null },
      rubricTable: null,
    },
    needsSpecialist: needs,
  };
}

type Element = NonNullable<StarterElement['element']>;

const earning = (rest: Partial<Element> = {}): Element => ({ labelKey: '', kind: 'earning', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false, ...rest });
const deduction = (rest: Partial<Element> = {}): Element => ({ labelKey: '', kind: 'deduction', inputUnit: 'amount', calculationKinds: ['fixed_amount'], recurrence: 'one_off', changeChannel: 'command', fixedPay: false, ...rest });
const informative = (rest: Partial<Element> = {}): Element => ({ labelKey: '', kind: 'informative', inputUnit: 'amount', calculationKinds: [], recurrence: 'one_off', changeChannel: 'command', fixedPay: false, ...rest });

/** A pack element (with its own copy key) or `null` to classify the core starter element of the same code. */
function item(code: string, element: Element | null, nature: string | null, incidences: Incidences = {}): StarterElement {
  return { code, element: element ? { ...element, labelKey: `${KEY}.starter.${code}` } : null, ...classification(nature, incidences) };
}

const STARTER: readonly StarterElement[] = [
  // Core starter elements, classified for Brazil.
  item('base_salary', null, '1000'),
  item('unpaid_absence', null, '9207'),
  item('overtime', null, '1003'),
  item('bonus', null, '1211'),
  item('commission', null, '1207'),
  item('salary_advance', null, null),
  item('advance_recovery', null, null),
  item('expense_reimbursement', null, '1603'),
  item('other_earning', null, null),
  item('other_deduction', null, null),
  // The pack's own elements.
  item('overtime_100', earning({ inputUnit: 'hours', calculationKinds: [] }), '1003'),
  item('rest_day_on_overtime', earning({ inputUnit: 'hours', calculationKinds: [] }), '1012'),
  item('salary_in_kind', earning({ recurrence: 'both' }), '1010'),
  item('unhealthiness_premium', earning({ calculationKinds: ['rate_of_base', 'fixed_amount'], recurrence: 'recurring', changeChannel: 'movement' }), '1202'),
  item('danger_premium', earning({ calculationKinds: ['rate_of_base'], recurrence: 'recurring', changeChannel: 'movement' }), '1203'),
  item('transfer_allowance', earning({ calculationKinds: ['rate_of_base'], recurrence: 'recurring', changeChannel: 'movement' }), '1204'),
  item('night_premium', earning({ inputUnit: 'hours', calculationKinds: [] }), '1205'),
  item('function_premium', earning({ calculationKinds: ['fixed_amount', 'rate_of_base'], recurrence: 'recurring', changeChannel: 'movement', fixedPay: true }), null),
  item('seniority_premium', earning({ calculationKinds: ['rate_of_base', 'table_lookup'], recurrence: 'recurring', changeChannel: 'movement', fixedPay: true }), null),
  item('profit_sharing', earning(), '1300'),
  item('daily_allowance', earning({ calculationKinds: ['fixed_amount', 'quantity_times_unit'] }), '1650'),
  item('award', earning(), '2501'),
  item('officer_fee', earning({ recurrence: 'recurring' }), '3506'),
  item('maternity_pay', earning({ inputUnit: 'days', calculationKinds: [] }), '4050'),
  item('thirteenth_salary', earning({ inputUnit: 'units', calculationKinds: [] }), '5001', { fgts: '12' }),
  item('vacation_pay', earning({ inputUnit: 'days', calculationKinds: [] }), null),
  item('vacation_one_third', earning({ inputUnit: 'days', calculationKinds: [] }), null),
  item('vacation_days_sold', earning({ inputUnit: 'days', calculationKinds: [] }), null),
  item('notice_in_lieu', earning({ inputUnit: 'days', calculationKinds: [] }), null),
  item('hour_bank_payout', earning({ inputUnit: 'hours', calculationKinds: [] }), null),
  item('internship_stipend', earning({ recurrence: 'recurring', changeChannel: 'movement', fixedPay: true }), null),
  item('social_security_employee', informative(), '9201'),
  item('income_tax_withheld', informative(), '9203'),
  item('rest_day_on_absences', deduction({ inputUnit: 'days', calculationKinds: [] }), '9210'),
  item('alimony', deduction({ calculationKinds: ['fixed_amount'], recurrence: 'recurring' }), '9213'),
  item('transport_voucher_share', deduction({ recurrence: 'recurring' }), '9216'),
  item('health_plan_contribution', deduction({ calculationKinds: ['fixed_amount', 'table_lookup'], recurrence: 'recurring' }), '9219'),
  item('union_dues', deduction({ calculationKinds: ['fixed_amount', 'rate_of_base'], recurrence: 'recurring' }), '9230'),
  item('assistential_contribution', deduction({ calculationKinds: ['fixed_amount', 'rate_of_base'], recurrence: 'recurring' }), '9232'),
  item('worker_credit_instalment', deduction({ recurrence: 'recurring' }), '9253', { socialSecurity: '00', incomeTax: '9', fgts: '31' }),
  item('fgts_informative', informative(), '9908'),
];

const NATURES = 'pay.element-natures';
const LISTS = {
  socialSecurity: 'pay.social-security-incidences',
  incomeTax: 'pay.income-tax-incidences',
  fgts: 'pay.fgts-incidences',
} as const;

/** The social security codes a rubric may use only when its nature allows the insured-only incidence. */
const INSURED_ONLY = ['15', '16'];

const isCode = (value: unknown): value is string => typeof value === 'string' && /^\d{1,4}$/.test(value);
const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

function validate(data: ClassificationData, date: string, tables: ClassificationTables): readonly ElementIssue[] {
  const issues: ElementIssue[] = [];
  const natures = tables.get(NATURES) as ElementNaturesContent | undefined;
  const nature = data.nature;
  let found: ElementNature | undefined;
  if (!isEmpty(nature)) {
    found = isCode(nature) && natures ? codeOn(natures, nature, date) : undefined;
    if (!found) issues.push({ field: ['packData', 'nature'], labelKey: `${KEY}.errors.nature` });
  }
  const incidences = data.incidences ?? {};
  if (typeof incidences !== 'object' || incidences === null) return [...issues, { field: ['packData', 'incidences'], labelKey: `${KEY}.errors.incidence` }];
  for (const name of INCIDENCES) {
    const value = (incidences as Record<string, unknown>)[name];
    if (isEmpty(value)) continue;
    const list = tables.get(LISTS[name]) as IncidenceCodesContent | undefined;
    if (!isCode(value) || !list || !codeOn(list, value, date)) {
      issues.push({ field: ['packData', 'incidences', name], labelKey: `${KEY}.errors.incidence` });
      continue;
    }
    if (name === 'socialSecurity' && INSURED_ONLY.includes(value) && found && !found.insuredOnlyIncidence) {
      issues.push({ field: ['packData', 'incidences', name], labelKey: `${KEY}.errors.insured_only` });
    }
  }
  const table = data.rubricTable;
  if (!isEmpty(table) && (typeof table !== 'string' || table.length > 8)) issues.push({ field: ['packData', 'rubricTable'], labelKey: `${KEY}.errors.rubric_table` });
  return issues;
}

const elements: PayElementsPort = {
  classificationRequired: () => true,
  starterElements: () => STARTER,
  datasets: [NATURES, LISTS.socialSecurity, LISTS.incomeTax, LISTS.fgts],
  validateClassification: (_element, data, date, tables) => validate(data, date, tables),
  summaryFields: [
    { field: 'nature', labelKey: `${KEY}.fields.nature` },
    { field: 'incidences.socialSecurity', labelKey: `${KEY}.fields.social_security` },
    { field: 'incidences.incomeTax', labelKey: `${KEY}.fields.income_tax` },
    { field: 'incidences.fgts', labelKey: `${KEY}.fields.fgts` },
  ],
};

/** Brazilian classifications (eSocial S-1010 natures and incidences) and the starter set. */
export const brPayElements = implementPort(br, payElementsPort, elements, {
  notes: [`${KEY}.validate_with_processor`],
});
