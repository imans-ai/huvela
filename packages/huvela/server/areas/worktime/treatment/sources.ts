/**
 * What the `treatment` group gives the calculation through the `results` group's registries
 * (`registerTreatmentSource`, `registerFindingContributor`), registered from the composition part:
 *
 * - `treatmentEffects`: applied disregards, inclusions, pairing hints, Declared Time and
 *   Justifications, and the requests still waiting, per relationship over a range.
 * - `contestFindings`: an open Contest of a day or a treatment is the finding `open_contest`, which
 *   blocks closing (a Contest of a whole statement is the closing group's gate).
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import type { FindingContributor, TreatmentEffects, TreatmentSource } from '../results';
import { openTreatmentItems, treatmentInputs } from './reads';
import { worktimeContest } from './schema';

async function effects(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly from: LocalDate; readonly to: LocalDate }): Promise<ReadonlyMap<Id, TreatmentEffects>> {
  const applied = await treatmentInputs(ctx, input);
  const open = await openTreatmentItems(ctx, input);
  const out = new Map<Id, TreatmentEffects>();
  for (const relationshipId of input.relationshipIds) {
    out.set(relationshipId, {
      disregarded: new Set(applied.disregarded.filter(item => item.relationshipId === relationshipId).map(item => item.journalId)),
      included: applied.included.filter(item => item.relationshipId === relationshipId).map(item => ({
        id: item.operationId,
        at: item.instant,
        direction: item.direction,
        dayHint: item.operationalDay,
        treatmentId: item.requestId,
      })),
      hints: applied.pairings.filter(item => item.relationshipId === relationshipId).map(item => ({
        journalId: item.journalId,
        direction: item.direction,
        dayHint: item.pairDay,
        treatmentId: item.operationId,
      })),
      declared: applied.declared.filter(item => item.relationshipId === relationshipId).map(item => ({
        id: item.id,
        from: item.startsAt,
        to: item.endsAt,
        treatmentId: item.id,
      })),
      justified: applied.justifications.filter(item => item.relationshipId === relationshipId).map(item => ({
        date: item.operationalDay,
        deviation: item.deviation,
        disposition: item.disposition,
        treatmentId: item.id,
      })),
      pending: open.filter(item => item.relationshipId === relationshipId && item.kind !== 'contest' && item.operationalDay !== null).map(item => ({
        date: item.operationalDay!,
        treatmentId: item.id,
      })),
    });
  }
  return out;
}

export const treatmentEffectsSource: TreatmentSource = { id: 'worktime.treatment', effects };

export const contestFindings: FindingContributor = {
  id: 'worktime.contests',
  async findings(ctx, input) {
    if (input.relationshipIds.length === 0) return [];
    const rows = await ctx.tx.select().from(worktimeContest).where(and(
      eq(worktimeContest.organizationId, ctx.organization.id),
      inArray(worktimeContest.relationshipId, [...input.relationshipIds]),
      eq(worktimeContest.state, 'open'),
      gte(worktimeContest.operationalDay, LocalDate.parse(input.from)),
      lte(worktimeContest.operationalDay, LocalDate.parse(input.to)),
    ));
    return rows.filter(row => row.operationalDay !== null && row.target !== 'statement').map(row => ({
      relationshipId: row.relationshipId,
      date: row.operationalDay!,
      finding: { kind: 'open_contest', severity: 'blocks_closing' as const, anchor: `contest:${row.id}`, fingerprint: row.id, params: {}, pack: false },
    }));
  },
};
