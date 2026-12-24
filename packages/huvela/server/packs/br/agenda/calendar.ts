/**
 * The `br` Country Pack's statutory calendar (`agenda.statutory-calendar`; ADR 0033): the recurring
 * deadlines of the personnel department in Brazil, as data. The agenda kernel turns it into the
 * non-authoritative source `br.statutory_calendar`, which an authoritative source of the
 * obligations area replaces family by family when it exists.
 *
 * NOT LEGAL ADVICE. Every deadline cites the law, act or official manual it comes from, and every
 * point that could not be confirmed is kept in `unconfirmed`, shown with the item and listed in
 * `./needs-validation.ts`. Due dates are computed by the calendar kernel's `deadline` on the Legal
 * Entity's calendar: `labour` days (Monday to Saturday) for the salary and the 13th salary,
 * `banking` days for filings and payments.
 *
 * Versions (append-only; the later publication wins for the dates it covers):
 *
 * - `2026.1`: the agenda kernel's first calendar.
 * - `2026.2`, a correction over the same dates, every date and rule checked against the official
 *   sources and the MOS S-1.3 (cons. até a NO S-1.3 12.2026, read on
 *   2026-11-15). Two rules changed: the eSocial periodic events (S-1200, S-1210, S-1299) are due on
 *   day 15 **postponed** to the next business day, as the MOS says for each of the three events
 *   (the first version brought it forward); the DCTFWeb's last business day is confirmed by IN RFB
 *   2.237/2024, art. 6º, as amended by IN RFB 2.248/2025, which replaces the day 15 of earlier
 *   rules. The MOS
 *   counts "dia útil para fins fiscais"; the calendar reads it as a banking day of the Legal
 *   Entity's calendar (needs-validation: br.agenda.fiscal-business-day).
 *
 * Still unconfirmed, each with its marker: the holiday rule of the FGTS on day 20
 * (needs-validation: br.agenda.fgts-monthly), the act behind the day 20 of the contributions and
 * the IRRF's own date (needs-validation: br.agenda.contributions-payment), the EFD-Reinf's act and
 * shift (needs-validation: br.agenda.efd-reinf-monthly), the shift of both 13th-salary instalments
 * (needs-validation: br.agenda.thirteenth-shift) and the yearly date of the income statement
 * (needs-validation: br.agenda.income-statement).
 *
 * Left out until confirmed: the RAIS, whose yearly date and whether it is still filed outside
 * eSocial were not verified (needs-validation: br.agenda.rais); event-driven deadlines (admission,
 * termination, accident report, leaves), which belong to the areas that own those facts; and the
 * payroll input cut-off around day 10, which is an Organization policy (an Organization item).
 */
import type { StatutoryCalendarContent, StatutoryDeadline } from '../../../kernel/agenda/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

const FIRST: StatutoryCalendarContent = {
  labelPrefix: 'huvela.pack.br.agenda',
  families: [
    { code: 'payroll', labelKey: 'huvela.pack.br.agenda.families.payroll' },
    { code: 'esocial', labelKey: 'huvela.pack.br.agenda.families.esocial' },
    { code: 'fgts', labelKey: 'huvela.pack.br.agenda.families.fgts' },
    { code: 'taxes', labelKey: 'huvela.pack.br.agenda.families.taxes' },
    { code: 'thirteenth', labelKey: 'huvela.pack.br.agenda.families.thirteenth' },
    { code: 'annual_statements', labelKey: 'huvela.pack.br.agenda.families.annual_statements' },
  ],
  deadlines: [
    {
      code: 'salary_payment',
      family: 'payroll',
      kind: 'deadline',
      recurrence: { every: 'month' },
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      applicability: 'all',
      source: 'CLT, art. 459, § 1º',
      reference: 'CLT, art. 459, § 1º',
      unconfirmed: null,
    },
    {
      code: 'esocial_periodic',
      family: 'esocial',
      kind: 'closing_period',
      recurrence: { every: 'month' },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 15, months: 1, dayKind: 'banking', shift: 'earlier' },
      applicability: 'all',
      source: 'eSocial, leiaute S-1.3 (MOS): S-1200, S-1210 e S-1299',
      reference: 'eSocial, MOS S-1.3: S-1200, S-1210 e S-1299',
      unconfirmed: 'O prazo do S-1210 no MOS ativo e a antecipação quando não há expediente bancário não foram confirmados.',
    },
    {
      code: 'fgts_monthly',
      family: 'fgts',
      kind: 'deadline',
      recurrence: { every: 'month' },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' },
      applicability: 'all',
      source: 'Lei 8.036/1990, art. 15, na redação da Lei 14.438/2022 (FGTS Digital)',
      reference: 'Lei 8.036/1990, art. 15',
      unconfirmed: 'A regra de feriados do vencimento do dia 20 não foi confirmada em fonte primária; fontes secundárias divergem.',
    },
    {
      code: 'contributions_payment',
      family: 'taxes',
      kind: 'deadline',
      recurrence: { every: 'month' },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 20, months: 1, dayKind: 'banking', shift: 'earlier' },
      applicability: 'all',
      source: 'Lei 8.212/1991, art. 30, I, b; recolhimento pelo DARF da DCTFWeb',
      reference: 'Lei 8.212/1991, art. 30, I, b',
      unconfirmed: 'O dia 20 é o prazo usual, sem conferência do ato vigente; o IRRF sobre salários pode seguir prazo próprio.',
    },
    {
      code: 'dctfweb_filing',
      family: 'taxes',
      kind: 'deadline',
      recurrence: { every: 'month' },
      anchor: 'period_start',
      rule: { kind: 'last_business_day', months: 1, dayKind: 'banking' },
      applicability: 'all',
      source: 'IN RFB 2.005/2021 e Manual da DCTFWeb (jan/2025)',
      reference: 'IN RFB 2.005/2021; Manual da DCTFWeb (jan/2025)',
      unconfirmed: 'O ato que mudou o prazo do dia 15 para o último dia útil do mês seguinte não foi localizado; a redação original da IN RFB 2.005/2021 fixava o dia 15.',
    },
    {
      code: 'efd_reinf_monthly',
      family: 'taxes',
      kind: 'deadline',
      recurrence: { every: 'month' },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 15, months: 1, dayKind: 'banking', shift: 'earlier' },
      applicability: 'when_applicable',
      source: 'EFD-Reinf (instrução normativa vigente não identificada)',
      reference: 'IN RFB 2.043/2021',
      unconfirmed: 'Em regra no dia 15 do mês seguinte; a instrução normativa vigente e a antecipação não foram conferidas.',
    },
    {
      code: 'thirteenth_first_instalment',
      family: 'thirteenth',
      kind: 'deadline',
      recurrence: { every: 'year', month: 11 },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 30, months: 0, dayKind: 'labour', shift: 'earlier' },
      applicability: 'all',
      source: 'Lei 4.749/1965, art. 2º',
      reference: 'Lei 4.749/1965, art. 2º',
      unconfirmed: 'A antecipação quando 30 de novembro não é dia útil não foi confirmada.',
    },
    {
      code: 'thirteenth_second_instalment',
      family: 'thirteenth',
      kind: 'deadline',
      recurrence: { every: 'year', month: 12 },
      anchor: 'period_start',
      rule: { kind: 'day_of_month', day: 20, months: 0, dayKind: 'labour', shift: 'earlier' },
      applicability: 'all',
      source: 'Lei 4.749/1965, art. 1º',
      reference: 'Lei 4.749/1965, art. 1º',
      unconfirmed: 'A antecipação quando 20 de dezembro não é dia útil não foi confirmada.',
    },
    {
      code: 'income_statement',
      family: 'annual_statements',
      kind: 'deadline',
      recurrence: { every: 'year', month: 2 },
      anchor: 'period_start',
      rule: { kind: 'last_business_day', months: 0, dayKind: 'banking' },
      applicability: 'all',
      source: 'Comprovante de rendimentos pagos e de IRRF, ato anual da Receita Federal',
      reference: 'Ato anual da Receita Federal',
      unconfirmed: 'A data depende do ato anual da Receita Federal; conferir a cada ano.',
    },
  ],
};

/** What version `2026.2` corrects in a deadline of the first version, by its code. */
const CORRECTIONS: Readonly<Record<string, Partial<StatutoryDeadline>>> = {
  esocial_periodic: {
    rule: { kind: 'day_of_month', day: 15, months: 1, dayKind: 'banking', shift: 'later' },
    source: 'eSocial, MOS S-1.3 (cons. até a NO S-1.3 12.2026): prazo de envio do S-1200, do S-1210 e do S-1299',
    unconfirmed: null,
  },
  dctfweb_filing: {
    source: 'IN RFB 2.237/2024, art. 6º, na redação da IN RFB 2.248/2025',
    reference: 'IN RFB 2.237/2024, art. 6º',
    unconfirmed: null,
  },
};

/** Version `2026.2`: the first version with its corrections. */
const CHECKED: StatutoryCalendarContent = {
  ...FIRST,
  deadlines: FIRST.deadlines.map(entry => ({ ...entry, ...CORRECTIONS[entry.code] })),
};

export const brStatutoryCalendar = defineStatutoryDataset<StatutoryCalendarContent>(br, {
  key: 'agenda.statutory-calendar',
  labelKey: 'huvela.pack.br.agenda.datasets.statutory_calendar',
  versions: [
    {
      version: '2026.1',
      validFrom: '2025-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'CLT, art. 459', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm' },
        { title: 'Lei 4.749/1965', url: 'https://www.planalto.gov.br/ccivil_03/leis/l4749.htm' },
        { title: 'Lei 8.036/1990', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8036consol.htm' },
        { title: 'Lei 8.212/1991', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'eSocial, documentação técnica (leiaute S-1.3)', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica' },
        { title: 'Manual da DCTFWeb (jan/2025)' },
      ],
      hash: 'sha256:89487bd7ec87a2104d0f746f0fa5b430b56d0329865f221a472b0fd4ab5f245d',
      content: FIRST,
    },
    {
      version: '2026.2',
      validFrom: '2025-01-01',
      validTo: null,
      publishedAt: '2026-11-15',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'CLT, art. 459', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm' },
        { title: 'Lei 4.749/1965', url: 'https://www.planalto.gov.br/ccivil_03/leis/l4749.htm' },
        { title: 'Lei 8.036/1990', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8036consol.htm' },
        { title: 'Lei 8.212/1991', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'Manual de Orientação do eSocial S-1.3 (cons. até a NO S-1.3 12.2026), S-1200, S-1210 e S-1299, prazo de envio', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/mos-s-1-3-consolidada-ate-a-no-s-1-3-12-2026.pdf' },
        { title: 'IN RFB 2.248/2025, que altera a IN RFB 2.237/2024 (art. 6º, prazo da DCTFWeb)', url: 'http://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=142687' },
      ],
      hash: 'sha256:8bd953bfa48ef7bb4b425cba0a8894696f3ad2258ffe51a638905ae970f68445',
      content: CHECKED,
    },
  ],
});
