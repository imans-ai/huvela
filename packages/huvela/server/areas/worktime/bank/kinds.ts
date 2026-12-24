/** Subject kinds, pages and the watched stream of the `bank` group (ADR 0043, ADR 0044). */
import { defineSubjectKind } from '../../../kernel/ids';
import { defineStream } from '../../../kernel/periods';

export const hourBankPlanKind = defineSubjectKind('worktime_hour_bank_plan');
export const hourBankEntryKind = defineSubjectKind('worktime_hour_bank_entry');
export const hourBankLotKind = defineSubjectKind('worktime_hour_bank_lot');
export const reservationKind = defineSubjectKind('worktime_hour_bank_reservation');
export const manualEntryKind = defineSubjectKind('worktime_hour_bank_manual_request');

/** A closed Time Sheet watches the bank: a manual entry or a reservation dated inside it raises a Period Impact. */
export const hourBankStream = defineStream('worktime.hour_bank');

export const MY_BANK_PAGE = '/huvela/me/time/bank';
export const BANK_PAGE = '/huvela/time/hour-bank';
