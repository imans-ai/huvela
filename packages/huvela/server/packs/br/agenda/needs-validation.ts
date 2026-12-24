/**
 * The `br` pack's needs-validation entries for the statutory calendar, part of the pack's list
 * (`./needs-validation.ts`). The whole dataset needs specialist validation; these are the points
 * that could not be confirmed for version `2026.2`. Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

const POINT = 'The statutory calendar dataset: every date and rule in it (needs specialist validation).';

export const BR_AGENDA_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.agenda.fiscal-business-day',
    point: POINT,
    reading: 'The MOS moves the day 15 of S-1200, S-1210 and S-1299 to the next "dia útil para fins fiscais"; the calendar reads that as the next banking day of the Legal Entity\'s calendar (national, state and municipal holidays).',
    source: 'MOS S-1.3 (cons. até a NO S-1.3 12.2026), S-1200, S-1210 and S-1299, "Prazo de envio", read on 2026-11-15.',
    confirm: 'Whether a state or municipal holiday postpones the federal eSocial deadline, or only national holidays and weekends do.',
  },
  {
    id: 'br.agenda.fgts-monthly',
    point: POINT,
    reading: 'The monthly FGTS is due on day 20 of the following month, brought forward to the banking day before.',
    source: 'Lei 8.036/1990, art. 15, as amended by Lei 14.438/2022; secondary sources disagree on the holiday rule.',
    confirm: 'The official rule when day 20 is not a business day (the business day before or after, and whether local holidays count).',
  },
  {
    id: 'br.agenda.contributions-payment',
    point: POINT,
    reading: 'Social security contributions and the IRRF on salaries are paid together on day 20 of the following month, brought forward to the banking day before.',
    source: 'Lei 8.212/1991, art. 30, I, b; the text in force was not read.',
    confirm: 'The day and shift in the act in force, and whether the IRRF on salaries has a date of its own that needs a separate deadline.',
  },
  {
    id: 'br.agenda.efd-reinf-monthly',
    point: POINT,
    reading: 'The EFD-Reinf, for employers it reaches, is due on day 15 of the following month, brought forward to the banking day before.',
    source: 'IN RFB 2.043/2021 (EFD-Reinf); the normative instruction in force was not identified.',
    confirm: 'The act in force, its day, and whether a non-business day brings it forward or postpones it (the MOS postpones the eSocial events of the same day).',
  },
  {
    id: 'br.agenda.thirteenth-shift',
    point: POINT,
    reading: 'The 13th salary\'s first instalment is due by 30 November and the second by 20 December (Lei 4.749/1965, arts. 1º and 2º), each brought forward to the labour day before when it is not one.',
    source: 'Lei 4.749/1965, arts. 1º and 2º.',
    confirm: 'What the law requires when 30 November or 20 December is a Sunday or a holiday.',
  },
  {
    id: 'br.agenda.income-statement',
    point: POINT,
    reading: 'The income statement (comprovante de rendimentos) is due by the last business day of February.',
    source: 'The date is set each year by a Receita Federal act on the comprovante de rendimentos.',
    confirm: 'The date of the act for each year, before the calendar relies on it.',
  },
  {
    id: 'br.agenda.rais',
    point: POINT,
    reading: 'The RAIS is left out of the calendar: employers in the eSocial groups that replaced it file nothing separately, and the yearly date for the others was not verified.',
    source: 'Lei 7.998/1990, Decreto 76.900/1975 and Portaria 1.127/2019 (RAIS and its replacement by the eSocial).',
    confirm: 'Which employers still file a RAIS outside eSocial in 2026 and 2027, and on which yearly date.',
  },
];
