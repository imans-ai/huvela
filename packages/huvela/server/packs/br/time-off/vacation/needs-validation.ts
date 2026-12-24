/**
 * What a specialist must confirm about the `br` pack's vacation rules
 * (CLT arts. 129 to 145). Each entry says the reading the code
 * implements, where it comes from and what to confirm. The code that implements a reading carries
 * the marker `needs-validation: <id>`. Part of the pack's list, through the time-off datasets' list
 * (`./needs-validation.ts`), so that the pack's marker test covers it.
 *
 * Nothing here is legal advice.
 */
import type { NeedsValidation } from '../../needs-validation';

export const BR_VACATION_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.time-off.vacation-suspension-extends-period',
    point: 'Loss of the period (art. 133): what counts as paid leave over 30 days, the sum of discontinuous benefits.',
    reading: 'Unpaid leave and other suspensions do not count towards the acquisition period, which is extended by their days; they are not a loss trigger.',
    source: 'CLT art. 133; its effect on an unpaid leave needs validation.',
    confirm: 'Whether a suspension extends the period or is simply not counted, and whether a long unpaid leave can end the period.',
  },
  {
    id: 'br.time-off.vacation-benefit-six-months',
    point: 'Loss of the period (art. 133, IV): more than six months of benefit, even if discontinuous.',
    reading: 'Benefit days are the days of a sickness or work-accident absence after the employer-paid days, summed over the period; the right is lost on the day the sum passes the number of calendar days in six months counted from the start of the period.',
    source: 'CLT art. 133, IV.',
    confirm: 'How six months are measured for discontinuous spells, and whether a benefit still pending counts (the code answers needs_review).',
  },
  {
    id: 'br.time-off.vacation-more-than-32',
    point: 'Whether more than 32 unjustified absences restarts the period.',
    reading: 'More than 32 unjustified absences give no vacation for the period (forfeited); the next period starts the day after it ends, as usual.',
    source: 'CLT art. 130.',
    confirm: 'That the period is not restarted.',
  },
  {
    id: 'br.time-off.vacation-proportional-fraction',
    point: 'The fraction rule for proportional vacation against the calendar-month reading used for the 13th salary.',
    reading: 'A month of the acquisition period, counted from its first day, counts when it has more than fourteen days; days above the band are not prorated at termination.',
    source: 'CLT art. 146, parágrafo único.',
    confirm: 'The counting of months from the start of the period, and whether days granted above the band by an agreement are prorated.',
  },
  {
    id: 'br.time-off.vacation-check-levels',
    point: 'The levels of the vacation checks: whether a start-day violation, a student outside school holidays and a notice under 30 days may ever proceed.',
    reading: 'Start-day and student violations are errors (needs_review while the fact is unknown); short notice is an exception with the worker\'s Acceptance.',
    source: 'ADR 0034.',
    confirm: 'Each level, and the evidence an exception should require.',
  },
  {
    id: 'br.time-off.vacation-cash-out',
    point: 'Selling days: the deadline, the base after a reduced band, the period it is paid with in a split.',
    reading: 'At most a third of the lot\'s days after the band (rounded down), asked by fifteen days before the end of the acquisition period (a later ask is an exception); paid with the period the worker names, the first by default.',
    source: 'CLT art. 143.',
    confirm: 'The rounding of a third of 24 or 18 days and the payment with a later period of a split.',
  },
  {
    id: 'br.time-off.vacation-late-days',
    point: 'Whether the double for late concession covers only the days taken after the deadline (TST Súmula 81).',
    reading: 'Days of a period after the lot\'s concession deadline are counted as late and handed to payroll; at termination every remaining day of an overdue lot is late.',
    source: 'CLT art. 137; TST Súmula 81.',
    confirm: 'The days the double covers, in programming and at termination.',
  },
  {
    id: 'br.time-off.vacation-thirteenth-advance',
    point: 'The January election of the 13th-salary advance.',
    reading: 'The election is open during the month the dataset names (January) of the year of the vacation; a vacation in that year cites it.',
    source: 'Lei 4.749/1965, art. 2º, §2º.',
    confirm: 'Whether an election made in January applies to every vacation of the year, and to a vacation starting in January itself.',
  },
  {
    id: 'br.time-off.vacation-acknowledgement',
    point: 'Electronic acknowledgement of the vacation notice and of the split and cash-out agreements.',
    reading: 'The notice asks for an acknowledgement; the worker\'s choices ask for an acknowledgement naming the exact periods and days, which the Country Pack may raise.',
    source: 'Huvela\'s Acceptance levels (ADR 0011).',
    confirm: 'Whether the built-in levels suffice as evidence.',
  },
];
