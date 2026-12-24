/**
 * The Contact Window (ADR 0145): when an external channel may contact a person, and its settings.
 *
 * - `contactWindow(ctx, { personId, at })` answers `{ open, nextOpensAt, source }`. Each of the
 *   person's relationships in force contributes its working time, and the window is their union:
 *   the Work Schedule through the working-window port (the time-tracking area), else the
 *   Establishment's setting in the Establishment's zone, else the Country Pack's default in the
 *   relationship's zone. An Establishment without a single window contributes nothing until a
 *   schedule is known. A person with no relationship in force has no working time to respect.
 * - The Organization may relax the rule (`setContactWindowRelaxed`); it is relaxed for a person
 *   only where every one of their relationships is under a pack that lets it.
 * - An Establishment's working window, or its declaration that it works in shifts
 *   (`setEstablishmentContactWindow`), and the settings screen's view (`contactWindowSettings`).
 *   Organization settings: the routes check `huvela.notifications.manage`.
 *
 * `decideContact` is what `emit` records for a row's external channels; a type declared `urgent`
 * breaks the window unless a pack refuses. Nothing is held yet: the holding is built with the first
 * external channel, so the decision is recorded and shown, not enforced.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { portFor } from '../country';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import { Id, newId } from '../ids';
import { people } from '../people-port';
import { type EmploymentContext, type EstablishmentView, employmentContext, getEstablishment, listEstablishments } from '../structure';
import { Instant, LocalDate, TimeZone } from '../time';
import {
  type ContactWindow, type EstablishmentWindowSetting, type SourcedInterval, type WeeklyWindow, type WindowSource, decideWindow, intervalsOn, orderedWindow,
  refuseWeeklyWindow,
} from './domain/contact-window';
import { refuse } from './errors';
import { contactPolicyKind, establishmentWindowKind } from './kinds';
import { type ContactWindowPolicy, contactWindowPort, workingWindowPort } from './ports';
import { type ContactDecision, notificationContactPolicy, notificationEstablishmentWindow } from './schema';

export { CONTACT_SOURCES, ESTABLISHMENT_WINDOW_SETTINGS } from './domain/contact-window';
export type { ContactSource, ContactWindow, EstablishmentWindowSetting, WeeklyWindow, WindowSource, WindowSpan } from './domain/contact-window';

/** Days looked at first (the day before to the day after), then up to this many days ahead. */
const HORIZON_DAYS = 14;

interface Place {
  readonly relationshipId: Id;
  /** The relationship's zone: its Work Location's, else its Establishment's, else its Legal Entity's. */
  readonly zone: TimeZone;
  readonly establishment: { readonly id: Id; readonly zone: TimeZone } | null;
  readonly policy: ContactWindowPolicy;
}

interface EstablishmentSetting {
  readonly noSingleWindow: boolean;
  readonly window: WeeklyWindow | null;
}

const policyOf = (entity: { readonly country: string }, on: LocalDate): ContactWindowPolicy => portFor(entity, contactWindowPort, on).policy(on);

/** The person's relationships in force on a date, each with its zones and its pack's policy. */
async function placesOf(ctx: OperationContext, personId: Id, on: LocalDate): Promise<Place[]> {
  const places: Place[] = [];
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on })) {
    let context: EmploymentContext;
    try {
      context = await employmentContext(ctx, { relationshipId: relationship.relationshipId, date: on });
    }
    catch (error) {
      // Not in force on the date, or a work setting the structure refuses: it gives no working time.
      if (HuvelaError.is(error)) continue;
      throw error;
    }
    places.push({
      relationshipId: relationship.relationshipId,
      zone: context.timeZone.zone,
      establishment: context.establishment === 'unknown' ? null : { id: context.establishment.id, zone: context.establishment.timeZone },
      policy: policyOf(context.legalEntity, on),
    });
  }
  return places;
}

async function settingsOf(ctx: OperationContext, establishmentIds: readonly Id[]): Promise<Map<Id, EstablishmentSetting>> {
  if (establishmentIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(notificationEstablishmentWindow)
    .where(and(eq(notificationEstablishmentWindow.organizationId, ctx.organization.id), inArray(notificationEstablishmentWindow.establishmentId, [...new Set(establishmentIds)])));
  return new Map(rows.map(row => [row.establishmentId, { noSingleWindow: row.noSingleWindow, window: row.window }]));
}

async function policyRow(ctx: OperationContext, options: { lock?: boolean } = {}) {
  const query = ctx.tx.select().from(notificationContactPolicy).where(eq(notificationContactPolicy.organizationId, ctx.organization.id));
  const [row] = await (options.lock ? query.for('update') : query);
  return row ?? null;
}

interface Gathered {
  readonly intervals: SourcedInterval[];
  readonly consulted: WindowSource[];
  withheld: boolean;
}

/** Adds the working time every place contributes on each local date from `from` to `to`. */
async function gather(ctx: OperationContext, personId: Id, places: readonly Place[], settings: ReadonlyMap<Id, EstablishmentSetting>, range: { from: LocalDate; to: LocalDate }, into: Gathered): Promise<void> {
  const port = workingWindowPort();
  for (let day = range.from; day <= range.to; day = LocalDate.addDays(day, 1)) {
    const schedules = new Map((port ? await port.workingWindow(ctx, { personId, day }) : []).map(item => [item.relationshipId, item.windows]));
    for (const place of places) {
      const windows = schedules.get(place.relationshipId);
      if (windows) {
        into.consulted.push('work_schedule');
        into.intervals.push(...windows.map(window => ({ from: Instant.parse(window.from), to: Instant.parse(window.to), source: 'work_schedule' as const })));
        continue;
      }
      const setting = place.establishment ? settings.get(place.establishment.id) : undefined;
      if (setting?.noSingleWindow) {
        into.withheld = true;
        continue;
      }
      if (setting?.window && place.establishment) {
        into.consulted.push('establishment');
        into.intervals.push(...intervalsOn(setting.window, day, place.establishment.zone).map(interval => ({ ...interval, source: 'establishment' as const })));
        continue;
      }
      into.consulted.push('pack_default');
      into.intervals.push(...intervalsOn(place.policy.defaultWindow, day, place.zone).map(interval => ({ ...interval, source: 'pack_default' as const })));
    }
  }
}

/** The window over the places: the near days first, then the horizon when nothing opens soon. */
async function windowOver(ctx: OperationContext, personId: Id, at: Instant, places: readonly Place[]): Promise<ContactWindow> {
  if (places.length === 0) return { open: true, nextOpensAt: null, source: 'none' };
  const policy = await policyRow(ctx);
  if (policy?.relaxed && places.every(place => place.policy.relaxable)) return { open: true, nextOpensAt: null, source: 'relaxed' };
  const settings = await settingsOf(ctx, places.flatMap(place => (place.establishment ? [place.establishment.id] : [])));
  const on = Instant.inZone(at, places[0]!.zone).date;
  const gathered: Gathered = { intervals: [], consulted: [], withheld: false };
  await gather(ctx, personId, places, settings, { from: LocalDate.addDays(on, -1), to: LocalDate.addDays(on, 1) }, gathered);
  const near = decideWindow(at, gathered.intervals, gathered);
  // An opening found in the near days stands if no later day can start before it.
  const later = places.map(place => Instant.startOfDay(LocalDate.addDays(on, 2), place.zone)).sort(Instant.compare)[0]!;
  if (near.open || (near.nextOpensAt !== null && !Instant.isAfter(near.nextOpensAt, later))) return near;
  await gather(ctx, personId, places, settings, { from: LocalDate.addDays(on, 2), to: LocalDate.addDays(on, HORIZON_DAYS) }, gathered);
  return decideWindow(at, gathered.intervals, gathered);
}

/**
 * Whether an external channel may contact a person at an instant, when it next may, and what that
 * rests on. The sender learns no schedule: only open or closed and the next opening.
 */
export const contactWindow = defineQuery('notifications.contactWindow', async (ctx, input: { personId: Id; at: Instant }): Promise<ContactWindow> => {
  const personId = Id.parse(input.personId);
  const at = Instant.parse(input.at);
  return windowOver(ctx, personId, at, await placesOf(ctx, personId, Instant.inZone(at, TimeZone.utc).date));
});

/** What `emit` records for a row's external channels. A recipient that is not a Person has no working time known. */
export async function decideContact(ctx: OperationContext, input: { personId: Id | null; at: Instant; urgent: boolean }): Promise<{ contact: ContactDecision; contactFrom: Instant | null }> {
  if (input.personId === null) return { contact: 'open', contactFrom: null };
  const places = await placesOf(ctx, input.personId, Instant.inZone(input.at, TimeZone.utc).date);
  // An urgent type breaks the window unless the pack of one of the person's relationships refuses.
  if (input.urgent && places.every(place => place.policy.urgentMayBreak)) return { contact: 'urgent', contactFrom: null };
  const window = await windowOver(ctx, input.personId, input.at, places);
  if (window.source === 'relaxed') return { contact: 'relaxed', contactFrom: null };
  if (window.open) return { contact: 'open', contactFrom: null };
  if (window.nextOpensAt !== null) return { contact: 'held', contactFrom: window.nextOpensAt };
  return { contact: 'withheld', contactFrom: null };
}

// ---------------------------------------------------------------------------------------------
// Settings

export interface EstablishmentWindowView {
  readonly establishmentId: Id;
  readonly name: string;
  readonly legalEntityName: string;
  /** The zone the window is read in. */
  readonly timeZone: TimeZone | null;
  readonly setting: EstablishmentWindowSetting;
  /** The Establishment's own window; `null` unless `setting` is `window`. */
  readonly window: WeeklyWindow | null;
  /** The pack's default, used while `setting` is `default`. */
  readonly defaultWindow: WeeklyWindow;
  /** Whether the Organization's relaxing applies here. */
  readonly relaxable: boolean;
  /** 0 while the default applies; send it back to change the setting. */
  readonly version: number;
}

export interface ContactWindowSettingsView {
  readonly relaxed: boolean;
  /** 0 while the rule was never changed. */
  readonly version: number;
  readonly establishments: readonly EstablishmentWindowView[];
}

type WindowRow = typeof notificationEstablishmentWindow.$inferSelect;

function establishmentView(establishment: EstablishmentView, row: WindowRow | undefined): EstablishmentWindowView {
  const policy = policyOf(establishment, establishment.on);
  return {
    establishmentId: establishment.id,
    name: establishment.attributes?.name ?? establishment.registrationFormatted,
    legalEntityName: establishment.legalEntityName,
    timeZone: establishment.attributes?.timeZone ?? null,
    setting: row ? (row.noSingleWindow ? 'no_single_window' : 'window') : 'default',
    window: row?.window ?? null,
    defaultWindow: policy.defaultWindow,
    relaxable: policy.relaxable,
    version: row?.version ?? 0,
  };
}

const windowText = (window: WeeklyWindow | null): string | null => (window === null ? null : window.map(span => `${span.day} ${span.from}-${span.to}`).join('; '));

/** Whether the Organization relaxed the rule, and every active Establishment's window. */
export const contactWindowSettings = defineQuery('notifications.contactWindowSettings', async (ctx, _input: Record<string, never>): Promise<ContactWindowSettingsView> => {
  const policy = await policyRow(ctx);
  const establishments = await listEstablishments(ctx, {});
  const rows = await ctx.tx.select().from(notificationEstablishmentWindow).where(eq(notificationEstablishmentWindow.organizationId, ctx.organization.id));
  return {
    relaxed: policy?.relaxed ?? false,
    version: policy?.version ?? 0,
    establishments: establishments.map(item => establishmentView(item, rows.find(row => row.establishmentId === item.id))),
  };
});

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);

/**
 * Relaxes the Contact Window for the Organization, or restores it. It is relaxed only for people
 * whose every relationship is under a pack that lets it (Portugal's would not). Send the version
 * last read (0 while never changed).
 */
export const setContactWindowRelaxed = defineCommand('notifications.setContactWindowRelaxed', async (ctx, input: { relaxed: boolean }): Promise<{ relaxed: boolean; version: number }> => {
  const current = await policyRow(ctx, { lock: true });
  ctx.expectVersion(current?.version ?? 0);
  const id = current?.id ?? newId();
  const now = ctx.clock.now();
  if (current) {
    await ctx.tx.update(notificationContactPolicy)
      .set({ relaxed: input.relaxed, updatedBy: actorOf(ctx), updatedAt: now, version: sql`${notificationContactPolicy.version} + 1` })
      .where(eq(notificationContactPolicy.id, current.id));
  }
  else {
    await ctx.tx.insert(notificationContactPolicy).values({ id, organizationId: ctx.organization.id, relaxed: input.relaxed, updatedBy: actorOf(ctx), updatedAt: now });
  }
  await recordAuditEvent(ctx, {
    action: 'notifications.contact_policy.changed',
    subject: { kind: contactPolicyKind, id },
    changes: [{ table: notificationContactPolicy, id, fields: [{ column: notificationContactPolicy.relaxed, from: current?.relaxed ?? false, to: input.relaxed }] }],
  });
  return { relaxed: input.relaxed, version: (current?.version ?? 0) + 1 };
});

/**
 * Sets an Establishment's working window (in its zone), declares that it works in shifts and has
 * no single window, or returns it to the pack's default. Send the version last read (0 while the
 * default applies). A window needs at least one span, each ending after it starts on its day.
 */
export const setEstablishmentContactWindow = defineCommand('notifications.setEstablishmentContactWindow', async (ctx, input: { establishmentId: Id; setting: EstablishmentWindowSetting; window?: WeeklyWindow | null }): Promise<EstablishmentWindowView> => {
  const establishment = await getEstablishment(ctx, { id: Id.parse(input.establishmentId) });
  let window: WeeklyWindow | null = null;
  if (input.setting === 'window') {
    const refusal = refuseWeeklyWindow(input.window ?? []);
    if (refusal) throw refuse('invalid_input', refusal, ['window']);
    window = orderedWindow(input.window ?? []);
  }
  const [current] = await ctx.tx.select().from(notificationEstablishmentWindow)
    .where(and(eq(notificationEstablishmentWindow.organizationId, ctx.organization.id), eq(notificationEstablishmentWindow.establishmentId, establishment.id)))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  const id = current?.id ?? newId();
  const now = ctx.clock.now();
  const noSingleWindow = input.setting === 'no_single_window';
  if (input.setting === 'default') {
    if (current) await ctx.tx.delete(notificationEstablishmentWindow).where(eq(notificationEstablishmentWindow.id, current.id));
  }
  else if (current) {
    await ctx.tx.update(notificationEstablishmentWindow)
      .set({ noSingleWindow, window, updatedBy: actorOf(ctx), updatedAt: now, version: sql`${notificationEstablishmentWindow.version} + 1` })
      .where(eq(notificationEstablishmentWindow.id, current.id));
  }
  else {
    await ctx.tx.insert(notificationEstablishmentWindow)
      .values({ id, organizationId: ctx.organization.id, establishmentId: establishment.id, noSingleWindow, window, updatedBy: actorOf(ctx), updatedAt: now });
  }
  await recordAuditEvent(ctx, {
    action: input.setting === 'default' ? 'notifications.establishment_window.reset' : 'notifications.establishment_window.changed',
    subject: { kind: establishmentWindowKind, id },
    changes: [{
      table: notificationEstablishmentWindow,
      id,
      fields: [
        { column: notificationEstablishmentWindow.noSingleWindow, from: current?.noSingleWindow ?? null, to: input.setting === 'default' ? null : noSingleWindow },
        { column: notificationEstablishmentWindow.window, from: windowText(current?.window ?? null), to: windowText(window) },
      ],
    }],
  });
  const [row] = await ctx.tx.select().from(notificationEstablishmentWindow).where(eq(notificationEstablishmentWindow.id, id));
  return establishmentView(establishment, row);
});
