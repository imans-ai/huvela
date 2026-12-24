/**
 * Statutory caps of justified absences as window checks: a type may carry a quantity per window
 * (`rolling_12_months`, `calendar_year`, `per_event`, `per_pregnancy`); the check counts the live
 * absences of the type in the window. No ledger. Exceeding a cap is a `warning` when HR records
 * what happened and an `exception` on a request; the days beyond it are recorded under the type HR
 * chooses.
 *
 * `windowCapCheck` is what the recording and request forms call before saving; the requests group
 * adds its pending requests to `used` when it calls it with `pendingDays`.
 */
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { timeOffAbsence } from '../absences/schema';
import { beyondCap, capWindow, inclusiveDays } from './domain/vocabulary';
import { notFound, refuse } from './errors';
import { VIEW } from './kinds';
import { leavesOf } from './pack';
import type { WindowCap } from './ports';
import { timeOffProtectionFact } from './schema';

export interface CapCheckInput {
  readonly relationshipId: Id;
  readonly typeCode: string;
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate;
  /** `record`: HR records what happened (a warning); `request`: someone asks for it (an exception). */
  readonly mode: 'record' | 'request';
  /** The absence being changed, left out of the count. */
  readonly excludeAbsenceId?: Id | null;
  /** Days or occurrences of pending requests of the type in the window, which the requests group adds. */
  readonly pendingQuantity?: number;
}

export interface CapCheck {
  readonly status: 'no_cap' | 'within' | 'beyond';
  readonly level: 'warning' | 'exception' | null;
  readonly cap: WindowCap | null;
  readonly window: { readonly from: LocalDate; readonly to: LocalDate } | null;
  readonly used: number;
  readonly requested: number;
  /** How much of the requested quantity is beyond the cap. */
  readonly beyond: number;
}

const NO_CAP: CapCheck = { status: 'no_cap', level: null, cap: null, window: null, used: 0, requested: 0, beyond: 0 };

/** The window a cap counts in, for a new absence starting on `startsOn`. */
async function windowFor(ctx: OperationContext, cap: WindowCap, relationshipId: Id, startsOn: LocalDate): Promise<{ from: LocalDate; to: LocalDate } | null> {
  const fixed = capWindow(cap.window, startsOn);
  if (fixed) return fixed;
  if (cap.window === 'per_pregnancy') {
    const [notice] = await ctx.tx.select({ from: timeOffProtectionFact.windowFrom }).from(timeOffProtectionFact).where(and(
      eq(timeOffProtectionFact.organizationId, ctx.organization.id),
      eq(timeOffProtectionFact.relationshipId, relationshipId),
      eq(timeOffProtectionFact.basis, 'pregnancy'),
      inArray(timeOffProtectionFact.state, ['proposed', 'confirmed']),
      sql`${timeOffProtectionFact.windowFrom} <= ${startsOn}`,
    )).orderBy(sql`${timeOffProtectionFact.windowFrom} desc`).limit(1);
    return notice ? { from: notice.from, to: startsOn } : null;
  }
  return null;
}

/** Checks one absence against its type's statutory cap. */
export async function checkWindowCap(ctx: OperationContext, input: CapCheckInput): Promise<CapCheck> {
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw notFound('time_off_absence');
  const entity = await getLegalEntity(ctx, { id: facts.legalEntityId });
  const startsOn = LocalDate.parse(input.startsOn);
  const endsOn = LocalDate.parse(input.endsOn);
  const cap = leavesOf(entity, startsOn)?.windowCap(input.typeCode, startsOn) ?? null;
  if (!cap) return NO_CAP;
  const requested = cap.unit === 'days' ? inclusiveDays(startsOn, endsOn) : 1;
  const window = await windowFor(ctx, cap, input.relationshipId, startsOn);
  let used = 0;
  if (window) {
    const rows = await ctx.tx.select({ startsOn: timeOffAbsence.startsOn, endsOn: timeOffAbsence.endsOn }).from(timeOffAbsence).where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.relationshipId, input.relationshipId),
      eq(timeOffAbsence.typeCode, input.typeCode),
      inArray(timeOffAbsence.state, ['reported', 'confirmed']),
      ...(input.excludeAbsenceId ? [ne(timeOffAbsence.id, input.excludeAbsenceId)] : []),
      sql`${timeOffAbsence.startsOn} <= ${window.to}`,
      sql`coalesce(${timeOffAbsence.endsOn}, ${timeOffAbsence.startsOn}) >= ${window.from}`,
    ));
    for (const row of rows) {
      if (cap.unit === 'occurrences') {
        used += 1;
        continue;
      }
      const from = LocalDate.max(row.startsOn, window.from);
      const to = LocalDate.min(row.endsOn ?? row.startsOn, window.to);
      if (to >= from) used += inclusiveDays(from, to);
    }
  }
  used += Math.max(0, input.pendingQuantity ?? 0);
  const beyond = beyondCap({ cap: cap.quantity, used, requested });
  return {
    status: beyond > 0 ? 'beyond' : 'within',
    level: beyond > 0 ? (input.mode === 'record' ? 'warning' : 'exception') : null,
    cap,
    window,
    used,
    requested,
    beyond,
  };
}

/** The cap check for a form, before saving: for the person themself, or a holder of `huvela.time_off.view`. */
export const windowCapCheck = defineQuery('time-off.windowCapCheck', async (ctx, input: CapCheckInput): Promise<CapCheck> => {
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw notFound('time_off_absence');
  const self = (await linkedPersonOf(ctx)) === facts.personId;
  if (!self && !ctx.can(VIEW)) throw refuse('no_access', 'outside_population');
  return checkWindowCap(ctx, input);
});
