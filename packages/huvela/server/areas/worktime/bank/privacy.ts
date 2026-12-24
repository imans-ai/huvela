/**
 * Processing Registry declarations of operation group `bank` of the `worktime` area: the hour-bank
 * ledger, reservations and manual requests (`time`). Basis: the legal obligation and the contract;
 * retention as the punches (`labour.records`); no automatic purge.
 *
 * Not legal advice.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { exportBank } from './privacy-handlers';
import { worktimeHourBankEntry, worktimeHourBankLot, worktimeHourBankManualRequest, worktimeHourBankReservation } from './schema';

export const privacy = [
  {
    activity: 'worktime.hour_bank',
    purposeKey: 'huvela.worktime.bank.purposes.hour_bank',
    dataClasses: ['time'],
    tables: [worktimeHourBankLot, worktimeHourBankEntry, worktimeHourBankReservation, worktimeHourBankManualRequest],
    legalBasis: 'legal_obligation',
    retention: 'labour.records',
    export: exportBank,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
