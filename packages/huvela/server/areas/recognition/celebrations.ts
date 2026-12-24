/**
 * Celebrations for the viewer (the only birthday and work-anniversary feature), computed when read
 * and never stored.
 *
 * - `celebrations(ctx, { from, to })`: the birthdays and work anniversaries in a window (at most
 *   62 days) of the people in the viewer's Celebration audience: their unit, Establishment or the
 *   whole Organization (the Organization setting), as Relationship Predicates over the viewer's
 *   own relationships in force, never wider than the viewer's Directory.
 * - `celebrationEventSource`: the Event Source the intranet's Events Calendar registers, with the
 *   same entries.
 *
 * Hidden: the audience, the Directory's opt-in for birthdays, the exclusions (no Host User, a
 * Visibility Restriction, not listed for the viewer, an anniversary switched off) and the date
 * arithmetic.
 */
import { linkedPersonOf } from '../../kernel/access';
import { type OperationContext, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { UNKNOWN, relationshipFacts } from '../../kernel/people-port';
import { LocalDate } from '../../kernel/time';
import { type CelebrationCandidate, type CelebrationKind, MAX_WINDOW_DAYS, celebrationsIn, scopePredicates, weekOf } from './domain/celebrations';
import { refuse } from './errors';
import { RECOGNITION_USE, recognitionToday } from './kinds';
import { type PersonRef, linkedPersons, personRefs } from './people';
import { celebrationDirectory } from './ports';
import { preferencesOf } from './preferences';
import { settingsOf } from './settings';

export interface Celebration {
  readonly kind: CelebrationKind;
  readonly person: PersonRef;
  readonly on: LocalDate;
  /** Whole years of service; `null` for a birthday or when the person hides the number. */
  readonly years: number | null;
}

export interface CelebrationsView {
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly items: readonly Celebration[];
}

async function celebrationsFor(ctx: OperationContext, from: LocalDate, to: LocalDate): Promise<Celebration[]> {
  if (!ctx.can(RECOGNITION_USE)) return [];
  const viewer = await linkedPersonOf(ctx);
  const directory = celebrationDirectory();
  if (viewer === null || directory === null) return [];
  const on = recognitionToday(ctx);
  const own = await relationshipFacts(ctx, { on, personIds: [viewer] });
  const settings = await settingsOf(ctx);
  const predicates = scopePredicates(settings.celebrationScope, own.length === 0
    ? null
    : {
        unitIds: own.flatMap(item => (item.unitId === UNKNOWN ? [] : [item.unitId])),
        establishmentIds: own.flatMap(item => (item.establishmentId === UNKNOWN ? [] : [item.establishmentId])),
      });
  if (predicates === null) return [];
  const facts = await relationshipFacts(ctx, { on, predicates });
  const serviceFrom = new Map<Id, LocalDate>();
  for (const item of facts) {
    const known = serviceFrom.get(item.personId);
    if (!known || LocalDate.compare(item.serviceFrom, known) < 0) serviceFrom.set(item.personId, item.serviceFrom);
  }
  const personIds = [...serviceFrom.keys()];
  if (personIds.length === 0) return [];
  const [listed, linked, preferences] = await Promise.all([directory.listed(ctx, { personIds }), linkedPersons(ctx, personIds), preferencesOf(ctx, personIds)]);
  const candidates: CelebrationCandidate[] = personIds.map(personId => ({
    personId,
    serviceFrom: serviceFrom.get(personId) ?? null,
    birthday: listed.get(personId)?.birthday ?? null,
    anniversary: preferences.get(personId)?.anniversary ?? 'shown',
    linked: linked.has(personId),
    listed: listed.has(personId),
  }));
  const days = celebrationsIn({ from, to, candidates });
  const named = await personRefs(ctx, days.map(item => item.personId));
  return days
    .filter(item => !named.restricted.has(item.personId))
    .map(item => ({ kind: item.kind, person: named.refs.get(item.personId)!, on: item.on, years: item.years }));
}

/** The Celebrations of the viewer's audience in `[from, to]` (inclusive, at most 62 days). */
export const celebrations = defineQuery('recognition.celebrations', async (ctx, input: { from: LocalDate; to: LocalDate }): Promise<CelebrationsView> => {
  const days = LocalDate.daysBetween(input.from, input.to);
  if (days < 0 || days > MAX_WINDOW_DAYS) throw refuse('invalid_input', 'invalid_window', ['to'], { max: MAX_WINDOW_DAYS });
  return { from: input.from, to: input.to, items: await celebrationsFor(ctx, input.from, input.to) };
});

/** This week's Celebrations (Monday to Sunday), for the Home card. */
export async function celebrationsThisWeek(ctx: OperationContext): Promise<CelebrationsView> {
  const week = weekOf(recognitionToday(ctx));
  return { ...week, items: await celebrationsFor(ctx, week.from, week.to) };
}

/** One entry of the Events Calendar: an all-day entry on a local date. */
export interface CelebrationEntry {
  /** Stable for the person, the kind and the day. */
  readonly id: string;
  readonly kind: CelebrationKind;
  readonly date: LocalDate;
  readonly personId: Id;
  readonly name: string | null;
  readonly years: number | null;
}

/**
 * The Event Source of Celebrations for the intranet's Events Calendar (`registerEventSource` of
 * the intranet): each entry under the viewer's own visibility.
 */
export const celebrationEventSource = {
  key: 'recognition.celebrations',
  async entries(ctx: OperationContext, window: { readonly from: LocalDate; readonly to: LocalDate }): Promise<CelebrationEntry[]> {
    const to = LocalDate.daysBetween(window.from, window.to) > MAX_WINDOW_DAYS ? LocalDate.addDays(window.from, MAX_WINDOW_DAYS) : window.to;
    if (LocalDate.compare(window.from, to) > 0) return [];
    return (await celebrationsFor(ctx, window.from, to)).map(item => ({
      id: `${item.kind}:${item.person.personId}:${item.on}`,
      kind: item.kind,
      date: item.on,
      personId: item.person.personId,
      name: item.person.name,
      years: item.years,
    }));
  },
} as const;
