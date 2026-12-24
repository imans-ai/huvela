/**
 * The demo's batched entry into the hour-bank ledger: opening balances as lots with their own dates
 * and a Document reference, and a compensation that leaves one person at the negative floor.
 * Refused outside a demo Organization: everywhere else, lots come only from closings and approved
 * manual entries. Each posting records its audit event.
 */
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { isDemoOrganization } from '../../../kernel/seeding';
import { LocalDate } from '../../../kernel/time';
import { hourBankEntryKind } from './kinds';
import { worktimeHourBankEntry } from './schema';
import { refusal, relationshipSubject } from './shared';
import { LedgerWriter } from './store';
import { scheduleExpiryWarnings } from './work';

export interface DemoBankInput {
  readonly relationshipId: Id;
  readonly lots: readonly { readonly earnedOn: LocalDate; readonly expiresOn: LocalDate; readonly seconds: number; readonly documentId?: Id | null }[];
  readonly debit?: { readonly on: LocalDate; readonly seconds: number } | null;
}

export const seedDemoBank = defineCommand('worktime.seedDemoBank', async (ctx, input: { items: readonly DemoBankInput[] }): Promise<{ posted: number }> => {
  if (!(await isDemoOrganization(ctx))) throw refusal('bank', 'domain_rule_violated', 'demo_only');
  let posted = 0;
  for (const item of input.items) {
    const subject = await relationshipSubject(ctx, item.relationshipId);
    const writer = await LedgerWriter.open(ctx, subject);
    for (const lot of item.lots) {
      const entry = await writer.credit({
        kind: 'opening_balance',
        earnedOn: LocalDate.parse(lot.earnedOn),
        expiresOn: LocalDate.parse(lot.expiresOn),
        workedSeconds: lot.seconds,
        creditedSeconds: lot.seconds,
        planVersionId: null,
        overtimeKind: 'overtime_band_1',
        premiumRate: '0.5',
        premiumProvenance: { source: 'demo opening balance' },
        source: 'opening_balance',
        sourceId: null,
        sourceResultId: null,
        documentId: lot.documentId ?? null,
        sheetId: null,
        note: 'Saldo inicial importado do sistema anterior',
        postedOn: LocalDate.parse(lot.earnedOn),
      });
      const credited = writer.ledger.lots.find(row => row.id === entry.lotId);
      if (credited) await scheduleExpiryWarnings(ctx, credited, [30, 7]);
      posted += 1;
    }
    if (item.debit) {
      await writer.debit({ kind: 'manual_entry', seconds: item.debit.seconds, postedOn: LocalDate.parse(item.debit.on), sheetId: null, note: 'Folga compensada' });
      posted += 1;
    }
    await writer.announce(null);
    const last = writer.ledger.entries.at(-1);
    if (last) {
      await recordAuditEvent(ctx, {
        action: 'worktime.hour_bank.demo_seeded',
        subject: { kind: hourBankEntryKind, id: last.id, personId: subject.personId, employmentRelationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
        changes: [{ table: worktimeHourBankEntry, id: last.id, fields: [worktimeHourBankEntry.kind, worktimeHourBankEntry.seconds] }],
      });
    }
  }
  return { posted };
});
