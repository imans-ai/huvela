/**
 * How a Movement is shown: its summary, and before and after per fact group as the groups preview
 * them. "Before" is what was in force the day before the effective date (as known now); "after" is
 * the Movement's absolute value.
 */
import type { RoutePreview } from '../../../../kernel/approvals';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import type { DataClass } from '../../../../db/schema/columns';
import { type MovementOrigin, type MovementState, type MovementType, reasonClassOf } from '../../relationships/core/domain/movement-types';
import { type MovementFinding, type MovementSubject, inForce } from '../../relationships/core/movements';
import { type FactGroup, type MovementReview, factGroup } from '../../relationships/core/ports';
import { originOf } from './hooks';
import type { MovementRow } from './rows';
import { type PreviewWord, previewWords } from './words';

/** One field of a group's preview, before and after, with both in words. */
export interface PreviewEntry {
  readonly field: string;
  readonly before: unknown;
  readonly after: unknown;
  /** The copy key of the field's name; `null` for a field of a group the engine does not know. */
  readonly labelKey: string | null;
  /** The value in words (names, copy keys, dates); `null` when it is empty. */
  readonly beforeWords: readonly PreviewWord[] | null;
  readonly afterWords: readonly PreviewWord[] | null;
}

/** One fact group a Movement changes, as the form and the Movement page show it. */
export interface MovementGroupView {
  readonly code: string;
  readonly labelKey: string;
  readonly dataClass: DataClass;
  /** The shaped value the Movement carries; `null` when the viewer may not read its class. */
  readonly after: unknown;
  readonly before: unknown;
  readonly preview: readonly PreviewEntry[];
}

/** A Movement as lists show it. */
export interface MovementSummary {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly type: MovementType;
  readonly state: MovementState;
  readonly reasonCode: string | null;
  readonly reasonClass: string | null;
  readonly effectiveDate: LocalDate;
  readonly correctsMovementId: Id | null;
  readonly approvalCaseId: Id | null;
  readonly batchId: Id | null;
  /** The record of another area it was proposed from (`{ area: 'journeys', ref }`), if any. */
  readonly origin: MovementOrigin | null;
  readonly groups: readonly string[];
  readonly requestedBy: string;
  readonly appliedAt: string | null;
  readonly createdAt: string;
  readonly version: number;
}

export function summaryOf(row: MovementRow, subject: Pick<MovementSubject, 'personId' | 'legalEntityId'>): MovementSummary {
  return {
    id: row.id,
    relationshipId: row.relationshipId,
    personId: subject.personId,
    legalEntityId: subject.legalEntityId,
    type: row.type,
    state: row.state,
    reasonCode: row.reasonCode,
    reasonClass: reasonClassOf(row.reasonCode),
    effectiveDate: row.effectiveDate,
    correctsMovementId: row.correctsMovementId,
    approvalCaseId: row.approvalCaseId,
    batchId: row.batchId,
    origin: originOf(row),
    groups: Object.keys(row.changes as Readonly<Record<string, unknown>>).sort(),
    requestedBy: row.requestedBy,
    appliedAt: row.appliedAt,
    createdAt: row.createdAt,
    version: row.version,
  };
}

/** What `proposeMovement` and the Movement page return. */
export interface MovementDetail extends MovementSummary {
  readonly groupsView: readonly MovementGroupView[];
  readonly findings: readonly MovementFinding[];
  readonly review: MovementReview | null;
  /** The effective date is before today: the rows touch dates a Period Lock may hold (an impact is recorded if one does). */
  readonly retroactive: boolean;
  /** The Approval Request Type the Movement is decided under. */
  readonly requestType: string;
  /** While a draft (or stale): who would decide it if it were submitted now, resolved today; `null` otherwise or when the route cannot be read. */
  readonly approvers: RoutePreview | null;
  readonly pack: string | null;
  readonly recordsOnly: boolean;
}

/**
 * Before and after of each group a Movement carries; `before` read the day before the effective
 * date. Each previewed field comes with its name and both values in words.
 */
export async function groupViews(
  ctx: OperationContext,
  input: { subject: Pick<MovementSubject, 'id' | 'country' | 'kind'>; effectiveDate: LocalDate; changes: Readonly<Record<string, unknown>> },
): Promise<MovementGroupView[]> {
  const groups = Object.keys(input.changes).map(code => factGroup(code)).filter((group): group is FactGroup => group !== undefined);
  const before = await inForce(ctx, groups, input.subject.id, LocalDate.addDays(input.effectiveDate, -1));
  const shaped = groups.map((group) => {
    const after = input.changes[group.id];
    const previous = before.get(group.id)?.value ?? null;
    return { group, after, before: previous, entries: after === undefined || after === null ? [] : group.preview(previous, after) };
  });
  const words = await previewWords(ctx, {
    subject: input.subject,
    effectiveDate: input.effectiveDate,
    groups: shaped.map(item => ({ code: item.group.id, before: item.before, after: item.after, entries: item.entries })),
  });
  return shaped.map((item, index) => ({
    code: item.group.id,
    labelKey: item.group.labelKey,
    dataClass: item.group.dataClass,
    after: item.after,
    before: item.before,
    preview: item.entries.map((entry, at) => {
      const described = words[index]?.[at];
      return { ...entry, labelKey: described?.labelKey ?? null, beforeWords: described?.before ?? null, afterWords: described?.after ?? null };
    }),
  }));
}
