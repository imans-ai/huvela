/**
 * The fact lanes of a career history: for one relationship, a lane per registered fact group
 * (status, contract terms, work setting, assignment, Cost Allocation and Reporting Line; a group a
 * later area registers gets its own lane), each holding the group's Timeline periods as believed
 * now, with the Movement or the Import Run that recorded each and whether it is a Correction.
 *
 * - The periods are read through each group's own `read`, the only read the registry offers,
 *   walking from the relationship's first day: a reading ends where the next one starts.
 * - A group whose Data Class the viewer does not read about the relationship is a lane of
 *   placeholders: each period with its dates and nothing of its value. The classes come from the
 *   access module, as the rest of the history's do.
 * - Each value is put into words the client shows as they come: the name of a unit, Job, Cost
 *   Centre, Establishment or manager on the period's first day, or a copy key for a code.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { KnownReading } from '../../../../kernel/timeline';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, STATUS_GROUP } from '../../relationships/core/fact-groups';
import { CORE_FACT_GROUPS } from '../../relationships/core/domain/movement-types';
import type { StatusValue } from '../../relationships/core/domain/status';
import type { RelationshipKind } from '../../relationships/core/domain/traits';
import type { FactGroup } from '../../relationships/core/ports';
import { contractTypesOf, relationshipPortFor } from '../../relationships/core/serving';
import {
  ASSIGNMENT_GROUP, type AssignmentFact, COST_ALLOCATION_GROUP, type CostAllocationFact, REPORTING_LINE_GROUP, type ReportingLineFact, WORK_SETTING_GROUP,
  type WorkSettingFact,
} from '../../relationships/placement/fact-groups';
import { type Labels, placementLabels } from '../../relationships/placement/reads';

/** A piece of a period's words: text the server already has (a name), or a copy key with its parameters. */
export type HistoryLabel
  = | { readonly text: string }
    | { readonly money: { readonly amount: string; readonly currency: string } }
    | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> };

/** One Timeline period of a fact group. */
export interface HistoryPeriod {
  /** The Timeline row. */
  readonly id: Id;
  readonly from: LocalDate;
  /** First day it no longer holds; `null` when it has no end. */
  readonly to: LocalDate | null;
  /** The viewer does not read the group's class: the period is a placeholder with no words. */
  readonly hidden: boolean;
  readonly label: readonly HistoryLabel[];
  /** The Movement that recorded it (the Correction Movement for a corrected period). */
  readonly movementId: Id | null;
  /** Loaded by an Import Run rather than decided by a Movement. */
  readonly imported: boolean;
  /** Recorded by a Correction. */
  readonly corrected: boolean;
}

/** One fact group of a relationship over time. */
export interface HistoryLane {
  readonly code: string;
  readonly labelKey: string;
  readonly hidden: boolean;
  readonly periods: readonly HistoryPeriod[];
}

export interface LaneRelationship {
  readonly id: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  readonly country: string | null;
}

/** The most periods a lane walks, against a Timeline that never ends. */
const MAX_PERIODS = 500;

/** The group's periods believed now, from the relationship's first day on. */
async function periodsOf(ctx: OperationContext, group: FactGroup, relationship: LaneRelationship): Promise<KnownReading<unknown>[]> {
  const out: KnownReading<unknown>[] = [];
  let date = relationship.start;
  for (let step = 0; step < MAX_PERIODS; step += 1) {
    const reading = (await group.read(ctx, { relationshipIds: [relationship.id], date })).get(relationship.id);
    if (!reading || reading.state === 'not_applicable') break;
    if (reading.state === 'unknown') {
      if (reading.knownFrom !== null && LocalDate.compare(reading.knownFrom, date) > 0) {
        date = reading.knownFrom;
        continue;
      }
      break;
    }
    out.push(reading);
    if (reading.to === null || LocalDate.compare(reading.to, date) <= 0) break;
    date = reading.to;
  }
  return out;
}

const percent = (share: string) => `${Math.round(Number(share) * 1000) / 10}%`;

/**
 * A fact group's value in words, as of `from`: a lane's period and a Movement's change are put
 * into words the same way.
 */
export async function factLabel(code: string, group: FactGroup, value: unknown, from: LocalDate, relationship: LaneRelationship, labels: Labels): Promise<HistoryLabel[]> {
  const name = (ref: { label: string | null; code: string | null }) => ({ text: ref.label ?? ref.code ?? '—' });
  switch (code) {
    case STATUS_GROUP:
      return [{ key: `huvela.people.relationships_core.states.${(value as { status: StatusValue }).status}` }];
    case CONTRACT_TERMS_GROUP: {
      const terms = value as ContractTermsFact;
      let type: HistoryLabel = { text: terms.contractType };
      try {
        if (relationship.country) {
          const rules = contractTypesOf(relationshipPortFor(relationship.country, from).port, relationship.kind);
          const rule = rules.find(item => item.type === terms.contractType && item.subtype === terms.contractSubtype) ?? rules.find(item => item.type === terms.contractType);
          if (rule) type = { key: rule.labelKey };
        }
      }
      catch {
        // No pack serves the country here (a test without composition): the code stands.
      }
      return [type, ...(terms.weeklyHours ? [{ key: 'huvela.people.relationships_core.hours_per_week', params: { hours: terms.weeklyHours } }] : [])];
    }
    case WORK_SETTING_GROUP: {
      const setting = await labels.workSetting(value as WorkSettingFact);
      return [
        name(setting.establishment),
        ...(setting.workLocation ? [name(setting.workLocation)] : []),
        { key: `huvela.people.relationships_placement.arrangements.${setting.arrangement}` },
      ];
    }
    case ASSIGNMENT_GROUP: {
      const assignment = await labels.assignment(from, value as AssignmentFact, false);
      return [name(assignment.job), name(assignment.unit)];
    }
    case COST_ALLOCATION_GROUP: {
      const allocation = await labels.costAllocation(from, value as CostAllocationFact);
      return allocation.shares.map(share => ({ text: `${name(share.costCentre).text} ${percent(share.share)}` }));
    }
    case REPORTING_LINE_GROUP: {
      const line = await labels.reportingLine(value as ReportingLineFact);
      return line.manager ? [name(line.manager)] : [{ key: `huvela.people.relationships_placement.modes.${line.mode}` }];
    }
    default:
      if (group.historyLabel) return [...group.historyLabel(value)];
      return group.preview(null, value).flatMap((entry) => {
        const after = entry.after;
        return after === null || after === undefined || typeof after === 'object' ? [] : [{ text: String(after) }];
      });
  }
}

const order = (code: string) => {
  const index = (CORE_FACT_GROUPS as readonly string[]).indexOf(code);
  return index < 0 ? CORE_FACT_GROUPS.length : index;
};

/** The lanes of one relationship, a group's values in words only where `reads(dataClass)`. */
export async function factLanes(
  ctx: OperationContext,
  input: { relationship: LaneRelationship; groups: readonly FactGroup[]; reads: (dataClass: string) => boolean; labels?: Labels },
): Promise<HistoryLane[]> {
  const labels = input.labels ?? placementLabels(ctx);
  const groups = [...input.groups].sort((a, b) => order(a.id) - order(b.id));
  const lanes: HistoryLane[] = [];
  for (const group of groups) {
    const hidden = !input.reads(group.dataClass);
    const periods: HistoryPeriod[] = [];
    for (const reading of await periodsOf(ctx, group, input.relationship)) {
      periods.push({
        id: reading.id,
        from: reading.from,
        to: reading.to,
        hidden,
        label: hidden ? [] : await factLabel(group.id, group, reading.value, reading.from, input.relationship, labels),
        movementId: reading.origin?.movementId ?? null,
        imported: Boolean(reading.origin?.importRunId),
        corrected: reading.kind === 'correction',
      });
    }
    lanes.push({ code: group.id, labelKey: group.labelKey, hidden, periods });
  }
  return lanes;
}
