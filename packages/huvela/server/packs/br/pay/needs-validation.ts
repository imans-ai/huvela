/**
 * The `br` pack's needs-validation entries for the pay datasets, part of the pack's list
 * (`./needs-validation.ts`). Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

const LAYOUT = 'eSocial leiautes S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), read on 2026-11-14';

export const BR_PAY_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.pay.incidence-dates',
    point: 'The natures and incidence code lists as Statutory Datasets .',
    reading: 'The social security (codIncCP) and FGTS (codIncFGTS) incidence codes are field domains of S-1010 that the layout publishes without dates, so the datasets apply the codes of the current layout to every fact date from 2014-01-01. Tabela 03 (natures) and Tabela 21 (income tax) are dated per code and are read as published.',
    source: `${LAYOUT}: S-1010, fields codIncCP and codIncFGTS; Anexo I, Tabelas 03 and 21.`,
    confirm: 'From which date each codIncCP and codIncFGTS code may be used (for example FGTS 21, aviso prévio indenizado, and 31, eConsignado), before a classification of a period before the current layout is checked against these lists.',
  },
  {
    id: 'br.pay.floor-conversion',
    point: 'The floor comparison across Pay Units and contracted hours (`pay.statutory.compareToFloor`).',
    reading: 'An amount is expressed as a month of the floor\'s hours: hourly times five times the weekly hours (the divisor 220 of a 44-hour week), daily times 30, weekly times 30/7, fortnightly times two, and a part-time monthly, daily, weekly or fortnightly amount is scaled up to the floor\'s hours before comparing. The minimum wage decrees state the value per month, per day (a thirtieth) and per hour (a 220th).',
    source: 'CLT art. 64 and art. 7, IV and V of the Constitution; Decreto 12.797/2025 (R$ 1.621,00 a month, R$ 54,04 a day, R$ 7,37 an hour).',
    confirm: 'Whether a weekly or fortnightly salary is compared with the monthly floor by 30/7 and by two, whether the minimum wage of a part-time contract is proportional to its hours for every Pay Unit, and how a state floor or a category floor is stated for part-time work.',
  },
  {
    id: 'br.pay.readjustment-proportionality',
    point: 'Proportionality for people hired after the previous data-base (`pay.adjustment.planRows`).',
    reading: 'Someone hired after the previous data-base (one year before the effect date) gets the share of the increase the clause states for the calendar month they were hired (`pay.readjustment_proportionality`, by `hire_month`), or the one share the clause states for every later hire. With no share for the month, the row is `needs_review`: no 1/12 rule is assumed.',
    source: 'No statute gives a formula: the instrument\'s clause on proportionality for hires after the data-base decides.',
    confirm: 'Whether the month of hire is the right key for the instruments the customers sign (some count months or fractions of 15 days, some exclude later hires), and whether the share applies to a fixed increase and to a ceiling as it does to the rate.',
  },
  {
    id: 'br.pay.readjustment-offsets',
    point: 'Compensable increases (the reasons marked `compensable_at_data_base`).',
    reading: 'When the clause offsets earlier raises, every increase of base pay since the previous data-base whose Movement reason the pack marks compensable (adjustment, retention, an advance on the readjustment) is taken off the base the rate applies to and then off the increase, which never goes below zero; promotions, merit and equity raises are kept.',
    source: 'No statute fixes it ("absorção/compensação"): the clause text decides.',
    confirm: 'Whether the offset applies before or after the ceiling, whether it reduces the base of the rate as well as the increase, and which reasons each instrument lets the employer compensate.',
  },
  {
    id: 'br.pay.readjustment-retroactive',
    point: 'The retroactive rebuild of base pay.',
    reading: 'The increase, rounded half up to the cent, is added to the base pay in force on the effect date and carried into every later interval of base pay: each later row is corrected to its own amount plus the increase, and a later compensable raise absorbs what it covers of it. Periods already closed receive Period Impacts; nothing else (overtime, DSR, vacation, 13th, FGTS) is recomputed.',
    source: 'CLT arts. 613 and 614 (term and effect of the instrument); differences are reckoned per competência, as the clause sets its effect date.',
    confirm: 'The rounding the instruments use, and whether a later absolute raise should keep the increase on top (as here) or be recomputed from the readjusted salary.',
  },
  {
    id: 'br.pay.readjustment-leavers',
    point: 'People who left after the data-base (ADR 0170).',
    reading: 'A relationship that ended on or after the effect date gets a row like everyone else; applying the adjustment records a Period Impact on the closed periods it was paid in and writes no Movement, so payroll can pay the difference in an individual Supplementary Run.',
    source: 'The instrument\'s clause; Huvela pays people who left in between through an individual Supplementary Run.',
    confirm: 'Whether every instrument extends the readjustment to people dismissed before it was signed, and how the difference interacts with the termination amounts already paid.',
  },
  {
    id: 'br.pay.tax-records',
    point: 'The Brazilian parts of the Tax Profile, Pay Declarations, Employer Pay Settings and Tax Allocations (`pay.records`).',
    reading: 'The Tax Profile says whether the worker has concurrent employments and, then, how this employer withholds social security (the eSocial indMV: 1 on the whole remuneration, 2 on the difference up to the ceiling, 3 nothing because the ceiling is reached elsewhere); a declaration states another employer\'s CNPJ, the contribution category and the remuneration of one competência; an Establishment carries CNAE, FPAS, third-party code, RAT (1, 2 or 3) and FAP (0.5 to 2.0) with its year; the Legal Entity its tax classification; a Tax Allocation its type, FPAS and third-party code. Only the formats are checked: Tabelas 08 and 10, the FPAS and third-party code lists are not shipped as datasets yet.',
    source: 'Lei 8.212/1991 (contribution ceiling, CPP and RAT) and the eSocial S-1.3 layout: S-1005, S-1020 and S-1200 (indMV codes).',
    confirm: 'The indMV codes and their meaning, which standing income-tax options the processor needs on the profile, the fields a declaration of other employers must carry, and the code lists of Tabelas 08 and 10, FPAS and third-party codes to ship as Statutory Datasets.',
  },
  {
    id: 'br.pay.payment-account',
    point: 'The Payment Account schemes (`pay.paymentSchemes`).',
    reading: 'A bank account is a three-digit bank code, a branch, an account number with its check digit and the account type; only the format is checked, since each bank has its own check-digit rule. A Pix key is a CPF (check digits verified), a CNPJ, an e-mail address, a +55 mobile number or a random key. That the worker holds the account is confirmed by the requester and verified by a second person; Huvela does not ask the bank.',
    source: 'CLT, arts. 459 and 464 (payment of salary).',
    confirm: 'Whether a salary account ("conta-salário") needs other data, whether a Pix key may receive salary under every agreement, and what evidence of holding the account the employer should keep.',
  },
];
