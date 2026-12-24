/**
 * The `br` pack's needs-validation entries for the time-off leave rules: the sickness, parental and
 * eSocial points. Part of the pack's list
 * through `./needs-validation.ts`. Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

export const BR_LEAVES_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.time-off.sickness-benefit-pending',
    point: 'Sickness: the treatment of days 16 onward while a benefit is pending or denied, and the payer during the gap after discharge.',
    reading: 'From day 16 the stretch is `benefit_pending`, payer `pending` and provisional until HR records the decision; a denial is settled by HR among employer-paid leave, unpaid leave or an unjustified absence, and a cessation before the recorded end leaves a provisional stretch with a Return Case.',
    source: 'Lei 8.213/1991, arts. 59 and 60; CLT art. 476.',
    confirm: 'Who pays from day 16 while the benefit is undecided and after a denial, and how the gap between discharge and an unfit return exam is treated.',
  },
  {
    id: 'br.time-off.sickness-aggregation',
    point: 'Sickness: the 60-day aggregation of spells of the same cause.',
    reading: 'A spell that started within 60 days of the end of an earlier one of the same cause, linked by the clinical reviewer, uses the employer-paid days the chain already used, up to 15.',
    source: 'Decreto 3.048/1999 (RPS), art. 75.',
    confirm: 'Whether the window counts from the end of the earlier spell, how three or more spells chain, and whether an unlinked spell always starts a new count.',
  },
  {
    id: 'br.time-off.parental-transition',
    point: 'Parental leaves: the Lei 15.371/2026 transition.',
    reading: 'The paternity days are read by the date of the birth: 5 until 2026-12-31, then 10, 15 and 20 (the last conditional on the fiscal target); a birth around 2027-01-01 and the extra third for a child with a disability are raised for review.',
    source: 'Lei 15.371/2026, arts. 10 and 11.',
    confirm: 'Which date selects the duration (birth, expected birth or start), when the conditional 20 days apply, the extra third for a child with a disability, and who pays the salário-paternidade.',
  },
  {
    id: 'br.time-off.hospitalisation-threshold',
    point: 'Parental leaves: the hospitalisation extension.',
    reading: 'A hospitalisation of the mother or the child of more than 14 days after the birth moves the start of the 120 days to the discharge.',
    source: 'ADI 6.327; the threshold comes from secondary sources.',
    confirm: 'The threshold and the rule of the ruling, read in the judgment itself.',
  },
  {
    id: 'br.time-off.empresa-cidada-eligibility',
    point: 'Parental leaves: Empresa Cidadã eligibility.',
    reading: 'The extension (60 days of maternity, 15 of paternity) is granted when the worker asks for it and the Legal Entity is enrolled on the date; while the pack keeps no enrolment the request stands for review.',
    source: 'Lei 11.770/2008.',
    confirm: 'The enrolment and tax-regime conditions, the deadline of the worker\'s request, and the reduced-hours alternative of Lei 14.457/2022.',
  },
  {
    id: 'br.time-off.joint-adoption-2026',
    point: 'Parental leaves: joint adoption in 2026.',
    reading: 'An adoption or guardianship before 2027 is recorded as one 120-day leave and raised for review.',
    source: 'Lei 15.371/2026 (governs adoption from 2027).',
    confirm: 'How two adoptive parents combine their leaves before Lei 15.371/2026 applies.',
  },
  {
    id: 'br.time-off.justified-absence-caps',
    point: 'Justified absences with legal caps.',
    reading: 'Blood donation once in each 12 months, cancer screening up to 3 days in each 12 months, the child\'s medical follow-up one day a year, and six prenatal appointments per pregnancy, each counted over the confirmed and pending absences of the type.',
    source: 'CLT art. 473, IV, IX, X, XI and XII.',
    confirm: 'Each window (rolling or calendar) and quantity, and how a Collective Agreement widens them.',
  },
  {
    id: 'br.time-off.s2230-deadlines',
    point: 'eSocial: the S-2230 deadlines per motive and which leaves are reported.',
    reading: 'A sickness or accident of more than 15 days and every parental leave are reported under the motive of Tabela 18; a sickness of 15 days or fewer is for review; no deadline is computed.',
    source: 'MOS S-1.3, S-2230 "Prazo de envio".',
    confirm: 'The deadline of each motive (MOS S-2230 items a to g) and whether short sickness spells summed within 60 days are reported.',
  },
];
