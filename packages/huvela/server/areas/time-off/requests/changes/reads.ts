/**
 * The changes asked of one request: its amendments and cancellation requests, newest first, read
 * through the access module under the viewer's lens (the worker, their manager, HR), and whether a
 * new change may be asked now. The request page shows them with "change dates" and "cancel" when
 * none is waiting.
 */
import { and, asc, desc, eq, getTableColumns, inArray, or } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { type LocalDate, today } from '../../../../kernel/time';
import { type Lens, readAnchored } from '../../entitlements/access';
import { type RequestRow, firstDay, lastDay } from '../common';
import { cancellableOn } from '../domain/lifecycle';
import { notFound } from '../errors';
import { requestKind } from '../kinds';
import { timeOffRequest, timeOffRequestPeriod } from '../schema';

export interface ChangePeriodView {
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  readonly dayPart: string;
}

export interface ChangeView {
  readonly id: Id;
  readonly number: string;
  readonly kind: 'amendment' | 'cancellation';
  readonly state: RequestRow['state'];
  readonly note: string | null;
  readonly quantity: string | null;
  readonly periods: readonly ChangePeriodView[];
  readonly approvalCaseId: Id | null;
  readonly version: number;
}

export interface RequestChangesView {
  readonly requestId: Id;
  /** The original's periods, for the before of a before-and-after. */
  readonly periods: readonly ChangePeriodView[];
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /** A change is waiting: nothing else may be asked until it resolves or is withdrawn. */
  readonly waiting: boolean;
  /** Whether the original can still be changed: approved, not started, nothing waiting. */
  readonly changeable: boolean;
  readonly version: number;
  readonly items: readonly ChangeView[];
}

const T = timeOffRequest;
const WAITING: readonly RequestRow['state'][] = ['draft', 'pending', 'returned'];

async function periodsOf(ctx: OperationContext, ids: readonly Id[]) {
  if (ids.length === 0) return [];
  return ctx.tx.select().from(timeOffRequestPeriod)
    .where(and(eq(timeOffRequestPeriod.organizationId, ctx.organization.id), inArray(timeOffRequestPeriod.requestId, [...ids])))
    .orderBy(asc(timeOffRequestPeriod.sequence));
}

/** The changes of a request the viewer may read; an original outside the viewer's lens is not found. */
export const requestChanges = defineQuery('time-off.requestChanges', async (ctx, input: { requestId: Id; lens?: Lens | null }): Promise<RequestChangesView> => {
  const lens = input.lens ?? 'self';
  const rows = await readAnchored<RequestRow>(ctx, {
    lens,
    subjectKind: requestKind,
    table: T,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(T), ...select })
      .from(T)
      .where(and(
        eq(T.organizationId, ctx.organization.id),
        where,
        or(eq(T.id, input.requestId), and(eq(T.originalRequestId, input.requestId), inArray(T.kind, ['amendment', 'cancellation']))),
      ))
      .orderBy(desc(T.createdAt), desc(T.id)),
  });
  const original = rows.find(row => row.id === input.requestId);
  if (!original) throw notFound();
  const periods = await periodsOf(ctx, rows.map(row => row.id));
  const viewOf = (id: Id): ChangePeriodView[] => periods.filter(period => period.requestId === id).map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, dayPart: period.dayPart }));
  const items: ChangeView[] = rows.flatMap((row) => {
    if (row.id === input.requestId || (row.kind !== 'amendment' && row.kind !== 'cancellation') || !row.state) return [];
    return [{
      id: row.id,
      number: row.number ?? '',
      kind: row.kind,
      state: row.state,
      note: row.note ?? null,
      quantity: row.quantity ?? null,
      periods: viewOf(row.id),
      approvalCaseId: row.approvalCaseId ?? null,
      version: row.version ?? 1,
    }];
  });
  const own = viewOf(original.id);
  const waiting = items.some(item => WAITING.includes(item.state));
  const entity = original.legalEntityId ? await getLegalEntity(ctx, { id: original.legalEntityId }) : null;
  const on = entity ? today(ctx.clock, entity.timeZone) : null;
  const changeable = !waiting && original.state === 'approved' && original.kind === 'request' && on !== null && cancellableOn(own, on);
  return {
    requestId: original.id,
    periods: own,
    from: own.length > 0 ? firstDay(own) : null,
    to: own.length > 0 ? lastDay(own) : null,
    waiting,
    changeable,
    version: original.version ?? 1,
    items,
  };
});
