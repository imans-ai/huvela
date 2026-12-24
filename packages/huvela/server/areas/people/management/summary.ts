/**
 * The team summary on "My team": counts and links that other areas contribute through
 * `registerTeamSummarySource` (`./ports.ts`), each counted over the viewer's team as "My team"
 * lists it today.
 *
 * Hidden: who the team is (current reports, an Acting Manager's for the period, each one the viewer
 * may read under `huvela.team.use`; never a former or a future report, never a report of a report);
 * the date (today, as authority follows the present); the Permission a source asks for; that a
 * source with nothing to say, a count of zero or a source that refuses is left out; the order.
 */
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { LocalDate } from '../../../kernel/time';
import { managementToday } from './kinds';
import { teamSummarySources } from './ports';
import { currentReportIds } from './team';

export interface TeamSummaryItem {
  /** The source's key. */
  readonly key: string;
  readonly labelKey: string;
  readonly count: number;
  readonly to: string;
}

export interface TeamSummaryView {
  readonly on: LocalDate;
  readonly items: readonly TeamSummaryItem[];
}

/** The team summary as of today: one line per source that counted something. */
export const teamSummary = defineQuery('people.teamSummary', async (ctx, _input: Record<string, never>): Promise<TeamSummaryView> => {
  const on = managementToday(ctx);
  const sources = teamSummarySources().filter(source => !source.permission || ctx.can(source.permission));
  if (sources.length === 0) return { on, items: [] };
  const team = await currentReportIds(ctx, on);
  if (!team || team.length === 0) return { on, items: [] };
  const relationshipIds = Object.freeze([...team]);
  const items: TeamSummaryItem[] = [];
  for (const source of sources) {
    try {
      const counted = await source.count(ctx, { relationshipIds, date: on });
      if (counted && Number.isInteger(counted.count) && counted.count > 0) {
        items.push({ key: source.key, labelKey: counted.labelKey, count: counted.count, to: counted.to });
      }
    }
    catch (error) {
      // A source that refuses (no access, not configured) leaves its line out; a fault is a fault.
      if (!HuvelaError.is(error)) throw error;
    }
  }
  return { on, items };
});
