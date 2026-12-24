/**
 * The needs-validation entries of the Brazil pack's people rules: one per point needing specialist
 * validation that the review of Movements, the chain and term rules and the
 * statutory document set encode. Spread into the pack's list (`./needs-validation.ts`); the code
 * that implements each reading carries its `needs-validation: <id>` marker. Not legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

export const BR_PEOPLE_RULES_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.people.written-agreement',
    point: 'CLT art. 468: which Movements need the employee\'s written agreement.',
    reading: 'Every Movement other than a hire that changes the contract terms, reduces pay or is made for a demotion asks for the person\'s Acceptance of its contract amendment. A change of Job, unit, manager or Cost Centre alone asks for none.',
    source: 'CLT art. 468.',
    confirm: 'Which changes of function, place, hours or remote work need a written agreement, and whether a promotion or a change the employee asked for needs one at all.',
  },
  {
    id: 'br.people.domicile-change',
    point: 'CLT art. 469: what counts as a change of domicile, and the exceptions.',
    reading: 'A Movement that moves the place of work to another municipality (by the official code, else by city and state; when it cannot tell, it assumes a move) asks for the person\'s consent; a Function of trust held after the move is treated as the exception of art. 469 § 1 (consent asked, not waited for). A contract clause providing for transfer cannot be recorded yet.',
    source: 'CLT art. 469.',
    confirm: 'Whether a change of municipality is a fair proxy for a change of domicile (metropolitan regions, a worker who does not move house), how an explicit or implied transfer clause and a real need of service are evidenced, and the 25% provisional-transfer supplement.',
  },
  {
    id: 'br.people.signature-block',
    point: 'Whether a missing signature may ever block a start.',
    reading: 'Until the effective date arrives the Movement waits for the Acceptance (blocking); from the effective date the missing signature no longer blocks and is a warning, so a change already in effect is recorded.',
    source: 'Product reading of CLT art. 468: a warning once the start date has arrived.',
    confirm: 'Whether a change in effect without the written agreement is void or only voidable (art. 468), and whether some changes (a reduction of pay or hours) must never be applied without it.',
  },
  {
    id: 'br.people.position-of-trust',
    point: 'Position of trust (art. 62, II) and the 40% differential.',
    reading: 'Assigning a Function warns that the pay of a position of trust must be at least 40% above the effective pay; with no pay fact group recorded the rule reports that it could not check, and with base pay before and after it warns when the new pay is less than 140% of the old.',
    source: 'CLT art. 62, II and sole paragraph.',
    confirm: 'Which Functions are positions of trust (management powers, not the title), whether the gratification is compared with the effective pay of the same period, and the banking rule of art. 224 § 2.',
  },
  {
    id: 'br.people.substitution-pay',
    point: 'Substitution pay of Acting Managers (TST Súmula 159, CLT art. 450).',
    reading: 'Every acting appointment of an employee warns that, while the substitution is not merely occasional, the substitute is owed the pay of the one substituted, and returns to the former position when it ends.',
    source: 'TST Súmula 159, I; CLT art. 450.',
    confirm: 'From how many days a substitution stops being occasional, whether it applies to cover of a vacant post (Súmula 159, II), and how the difference is paid.',
  },
  {
    id: 'br.people.fixed-term-succession',
    point: 'Fixed-term succession (CLT art. 452).',
    reading: 'A new CLT fixed term (with or without a subtype of trial or apprenticeship) with the same Legal Entity starting on or before six months after the last day of another warns; the exceptions for specialised services or certain events are not modelled. Temporary work, internships and mandates do not count.',
    source: 'CLT art. 452.',
    confirm: 'Whether the six months count from the last day, whether a trial followed by a fixed term counts, and how the exceptions are recorded.',
  },
  {
    id: 'br.people.rehire-quarantine',
    point: 'Rehire quarantine controls.',
    reading: 'A former employee of a Legal Entity placed back with it as an external worker (through a contractor) within 18 months of the last day warns (Lei 6.019/1974 art. 5-D). No general rehire quarantine is enforced, and quarantine controls an Organization configures are not checked yet.',
    source: 'Lei 6.019/1974, art. 5-D.',
    confirm: 'Whether art. 5-D applies to an external worker the Organization records (it binds the contractor), its exception for retirees, and which internal quarantine controls are lawful.',
  },
  {
    id: 'br.people.temporary-interval',
    point: 'Temporary-work intervals (Lei 6.019/1974).',
    reading: 'A temporary worker (subtype temporary or category 106) placed again with the same client (the External Party of the contract terms) on or before the 90th day after the last day is blocked; when either client is not recorded it warns that it could not check. The first term is limited to 180 days and the whole, with one extension, to 270.',
    source: 'Lei 6.019/1974 art. 10 §§ 1, 2 and 5.',
    confirm: 'How the 90 days are counted (MTE guidance), whether the interval applies only after the full 270 days were used, and which party records the client.',
  },
  {
    id: 'br.people.term-extensions',
    point: 'Intern and apprentice limits, and the extensions of a fixed term.',
    reading: 'A later Movement counts a running fixed term from the relationship\'s first day and its extensions from the contract terms: a trial and a CLT fixed term may be extended once, an apprenticeship never; an internship lasts two years. Moving the planned end later on the same subtype is an extension. The exceptions for people with a disability are not modelled.',
    source: 'CLT arts. 428 § 3, 445 and 451; Lei 11.788/2008 art. 11.',
    confirm: 'Whether a shorter planned end then moved back counts as an extension, what a passed limit turns the contract into, and the disability exceptions.',
  },
  {
    id: 'br.people.establishment-change-filing',
    point: 'Whether a change of Establishment inside one employer is always an S-2206.',
    reading: 'A Movement that changes the contract terms, the Job or Function, the Establishment, the pay or the schedule returns the S-2206 deadline; a change of unit, manager or Cost Centre alone returns none.',
    source: 'eSocial S-1.3, S-2206.',
    confirm: 'Which S-2206 fields a change of Establishment touches (localTrabalho), whether a change of unit is a change of lotação, and the events a transfer between Establishments needs.',
  },
  {
    id: 'br.people.filing-deadlines',
    point: 'The deadlines of S-2205 and S-2206.',
    reading: 'Both are due on the 15th of the month after the change; the earlier limit (before a periodic event of the period) and any shift of a non-business day are not applied.',
    source: 'eSocial S-1.3, S-2205 and S-2206 (envio até o dia 15 do mês seguinte).',
    confirm: 'The MOS rule in force for the two events, including the periodic-event limit and non-business days.',
  },
  {
    id: 'br.people.restricted-documents',
    point: 'Lei 9.029 and the list of forbidden or justification-only documents; criminal-record certificates per activity.',
    reading: 'Pregnancy and sterilisation certificates are forbidden; a criminal-record certificate may be asked for only by a requirement that names the Job and records why. No activity is pre-listed as justifying it.',
    source: 'Lei 9.029/1995 art. 2, I; TST IRR 243000-58.2013.5.13.0023.',
    confirm: 'Other documents to forbid (an HIV test, credit records), and the activities for which the law or the nature of the work justifies a criminal-record certificate.',
  },
  {
    id: 'br.people.number-correction',
    point: 'Registration-number rules: when a number may no longer be corrected.',
    reading: 'An employee\'s Registration Number is presumed transmitted (S-2200 or S-2190 are due by the day before the start) from the start date, and from then a correction is vetoed; until transmissions are recorded no earlier veto is possible.',
    source: 'eSocial S-1.3, S-2190 and S-2200 (sent by the day before the start).',
    confirm: 'Whether a matricula already sent can be corrected by a rectifying event or only by excluding and sending the admission again, and whether a correction should stay possible after the start while nothing was transmitted.',
  },
  {
    id: 'br.people.no-show-window',
    point: 'Cancelling the admission of a worker who never came in (a no-show), instead of terminating it.',
    reading: 'Up to 10 calendar days after the start date, a confirmed employee who never worked may be cancelled when no area objects (no time recorded, no payroll run including them, no other Movement applied); the admission filing is then excluded (S-3000) rather than followed by a termination. Later, or with any objection, it is a termination through an Offboarding Case.',
    source: 'eSocial S-1.3, S-3000 (exclusion of events).',
    confirm: 'Whether an admission already transmitted may be excluded when the worker never started, until when (the month\'s periodic events, the FGTS digital), and whether the employer owes anything for the days between the start and the cancellation.',
  },
  {
    id: 'br.people.separation-classes',
    point: 'Which Separation Class (voluntary, involuntary, mutual, end of term, retirement, death, other) each eSocial Tabela 19 termination motive belongs to, for turnover statistics.',
    reading: 'The worker\'s own decision (07, 04, 08, 09) is voluntary; the employer\'s (01, 02, 03, 14, 15, 26, 27, 41, 42, 47 to 49) and the indirect termination (17) are involuntary; the agreement of art. 484-A (33) is mutual; reciprocal fault (05) is other; the end of a term or an office (06, 35, 40) is end of term; every retirement (18 to 20, 38, 39) is retirement; death (10) is death; transfers, public-service, military and technical motives are other. The starter reasons map to 07, 02, 01, 33, 06, 38, 10 and 11.',
    source: 'eSocial Tabela 19 (dataset people.termination-motives), used in S-2299.',
    confirm: 'Whether the indirect termination (17) and reciprocal fault (05) are read as the employer\'s or the worker\'s decision in Brazilian turnover practice, and whether the end of an intermittent contract (35) is an end of term.',
  },
];
