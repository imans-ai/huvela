/**
 * The reads of Recognitions:
 *
 * - `wall(ctx, { valueCode?, from?, to?, unitId?, establishmentId?, involvingMe?, cursor? })`: the
 *   public Recognitions, newest first, with a keyset cursor; filters by Company Value, period,
 *   unit (with the units below it) or Establishment of anyone named on it today, and "involving
 *   me". No reactions, comments, counts, rankings or statistics. With the wall switched off it is
 *   empty and says so. The first page carries the filters' choices.
 * - `mine(ctx, {})`: what the viewer gave and received (removed ones left out), the publication
 *   questions waiting for them and their preferences.
 * - `forFeed(ctx, { ids })`: the current rendition of each Recognition the viewer may see on the
 *   wall, for the intranet's Feed Entries; the others are left out, so a withdrawn one disappears.
 * - `receivedBy(ctx, { personId, period })`: what a person received in a period that the viewer
 *   could already see, for the self-review. No count is offered.
 */
import { and, desc, eq, gte, inArray, lt, or } from 'drizzle-orm';
import { orgChoices } from '../org';
import type { CatalogLabels } from '../../kernel/catalog';
import { type OperationContext, defineQuery } from '../../kernel/http';
import { Id } from '../../kernel/ids';
import { UNKNOWN, relationshipFacts } from '../../kernel/people-port';
import { structureChoices } from '../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';
import type { AnniversaryDisplay, Preference } from './domain/model';
import { noPermission, refuse } from './errors';
import { RECOGNITION_USE, recognitionToday } from './kinds';
import { preferencesOf } from './preferences';
import { companyValues } from './recognitions';
import { recognitionRecipient, recognitionRecognition } from './schema';
import { type RecognitionCard, type RecognitionRow, type Standings, cardOf, standingsOf } from './standing';

export const WALL_PAGE_SIZE = 20;
const BATCH = 60;

export interface WallInput {
  readonly valueCode?: string | null;
  readonly from?: LocalDate | null;
  readonly to?: LocalDate | null;
  readonly unitId?: Id | null;
  readonly establishmentId?: Id | null;
  readonly involvingMe?: boolean | null;
  /** The `next` of the previous page. */
  readonly cursor?: string | null;
}

export interface WallOptions {
  readonly values: readonly { readonly code: string; readonly labels: CatalogLabels; readonly labelKey: string | null }[];
  readonly units: readonly { readonly id: Id; readonly name: string; readonly depth: number }[];
  readonly establishments: readonly { readonly id: Id; readonly name: string }[];
}

export interface WallPage {
  /** `false`: the Organization switched the wall off; Recognitions stay between author and recipients. */
  readonly enabled: boolean;
  readonly items: readonly RecognitionCard[];
  readonly next: string | null;
  /** The filters' choices, on the first page only. */
  readonly options: WallOptions | null;
  /** Whether the viewer is a Person who can give and receive Recognitions. */
  readonly viewerLinked: boolean;
}

function encodeCursor(row: Pick<RecognitionRow, 'givenAt' | 'id'>): string {
  return Buffer.from(`${row.givenAt}|${row.id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { givenAt: Instant; id: Id } {
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  try {
    return { givenAt: Instant.parse(at ?? ''), id: Id.schema.parse(id) };
  }
  catch {
    throw refuse('invalid_input', 'invalid_cursor', ['cursor']);
  }
}

/** The Persons named on Recognitions (author and recipients). */
function participantsOf(standings: Standings, id: Id): Id[] {
  const standing = standings.items.get(id);
  return standing ? [standing.row.authorPersonId, ...standing.parts.map(part => part.personId)] : [];
}

/** Whether anyone named works today in the unit (or below it) or the Establishment asked for. */
async function placeMatcher(ctx: OperationContext, input: WallInput): Promise<((personIds: readonly Id[]) => Promise<boolean>) | null> {
  if (!input.unitId && !input.establishmentId) return null;
  const on = recognitionToday(ctx);
  const cache = new Map<Id, boolean>();
  return async (personIds) => {
    const unknown = personIds.filter(id => !cache.has(id));
    if (unknown.length > 0) {
      const facts = await relationshipFacts(ctx, { on, personIds: unknown });
      for (const id of unknown) cache.set(id, false);
      for (const item of facts) {
        const inUnit = input.unitId ? item.unitLine !== UNKNOWN && item.unitLine.includes(input.unitId) : true;
        const inSite = input.establishmentId ? item.establishmentId === input.establishmentId : true;
        if (inUnit && inSite) cache.set(item.personId, true);
      }
    }
    return personIds.some(id => cache.get(id) === true);
  };
}

async function wallOptions(ctx: OperationContext): Promise<WallOptions> {
  const [values, org, structure] = await Promise.all([companyValues(ctx), orgChoices(ctx, {}), structureChoices(ctx, {})]);
  return {
    values,
    units: org.units.map(unit => ({ id: unit.id, name: unit.name, depth: unit.depth })),
    establishments: structure.establishments.map(site => ({ id: site.id, name: site.name })),
  };
}

export const wall = defineQuery('recognition.wall', async (ctx, input: WallInput): Promise<WallPage> => {
  if (!ctx.can(RECOGNITION_USE)) throw noPermission(RECOGNITION_USE);
  const first = !input.cursor;
  const options = first ? await wallOptions(ctx) : null;
  const probe = await standingsOf(ctx, []);
  if (!probe.settings.wallOn) return { enabled: false, items: [], next: null, options, viewerLinked: probe.viewer !== null };
  const conditions = [eq(recognitionRecognition.organizationId, ctx.organization.id), eq(recognitionRecognition.state, 'active'), eq(recognitionRecognition.audience, 'public')];
  if (input.valueCode) conditions.push(eq(recognitionRecognition.valueCode, input.valueCode));
  if (input.from) conditions.push(gte(recognitionRecognition.givenAt, Instant.startOfDay(input.from, TimeZone.utc)));
  if (input.to) conditions.push(lt(recognitionRecognition.givenAt, Instant.startOfDay(LocalDate.addDays(input.to, 1), TimeZone.utc)));
  if (input.involvingMe) {
    if (probe.viewer === null) return { enabled: true, items: [], next: null, options, viewerLinked: false };
    const mine = ctx.tx.select({ id: recognitionRecipient.recognitionId }).from(recognitionRecipient)
      .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), eq(recognitionRecipient.personId, probe.viewer)));
    conditions.push(or(eq(recognitionRecognition.authorPersonId, probe.viewer), inArray(recognitionRecognition.id, mine))!);
  }
  const place = await placeMatcher(ctx, input);
  let after = input.cursor ? decodeCursor(input.cursor) : null;
  const items: RecognitionCard[] = [];
  let next: string | null = null;
  for (;;) {
    const page = await ctx.tx.select().from(recognitionRecognition)
      .where(and(...conditions, ...(after
        ? [or(lt(recognitionRecognition.givenAt, after.givenAt), and(eq(recognitionRecognition.givenAt, after.givenAt), lt(recognitionRecognition.id, after.id)))!]
        : [])))
      .orderBy(desc(recognitionRecognition.givenAt), desc(recognitionRecognition.id))
      .limit(BATCH);
    const standings = await standingsOf(ctx, page);
    for (const row of page) {
      const standing = standings.items.get(row.id)!;
      after = { givenAt: row.givenAt, id: row.id };
      if (standing.publication !== 'public') continue;
      if (place && !(await place(participantsOf(standings, row.id)))) continue;
      items.push(cardOf(standings, standing));
      if (items.length === WALL_PAGE_SIZE) break;
    }
    if (items.length === WALL_PAGE_SIZE) {
      next = encodeCursor(items[items.length - 1]!);
      break;
    }
    if (page.length < BATCH) break;
  }
  return { enabled: true, items, next, options, viewerLinked: probe.viewer !== null };
});

export interface MinePage {
  readonly viewerLinked: boolean;
  readonly wallOn: boolean;
  readonly given: readonly RecognitionCard[];
  readonly received: readonly RecognitionCard[];
  /** Received Recognitions whose publication waits for the viewer's answer. */
  readonly questions: readonly RecognitionCard[];
  readonly preference: {
    readonly show: Preference | null;
    readonly organizationDefault: Preference;
    readonly anniversary: AnniversaryDisplay;
    readonly version: number;
  } | null;
}

const MINE_LIMIT = 100;

/** What the viewer gave and received, newest first, at most the last hundred of each. */
export const mine = defineQuery('recognition.mine', async (ctx, _input: Record<string, never>): Promise<MinePage> => {
  if (!ctx.can(RECOGNITION_USE)) throw noPermission(RECOGNITION_USE);
  const probe = await standingsOf(ctx, []);
  const viewer = probe.viewer;
  if (viewer === null) return { viewerLinked: false, wallOn: probe.settings.wallOn, given: [], received: [], questions: [], preference: null };
  const received = ctx.tx.select({ id: recognitionRecipient.recognitionId }).from(recognitionRecipient)
    .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), eq(recognitionRecipient.personId, viewer)));
  const rows = await ctx.tx.select().from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, ctx.organization.id), or(eq(recognitionRecognition.authorPersonId, viewer), inArray(recognitionRecognition.id, received))))
    .orderBy(desc(recognitionRecognition.givenAt), desc(recognitionRecognition.id));
  const standings = await standingsOf(ctx, rows);
  const cards = rows.map(row => standings.items.get(row.id)!).filter(standing => standing.visible).map(standing => cardOf(standings, standing));
  const given = cards.filter(card => card.role === 'author');
  const got = cards.filter(card => card.role === 'recipient');
  const asked = got.filter(card => card.myPart === 'pending' && probe.settings.wallOn);
  const preference = (await preferencesOf(ctx, [viewer])).get(viewer)!;
  return {
    viewerLinked: true,
    wallOn: probe.settings.wallOn,
    given: given.slice(0, MINE_LIMIT),
    received: got.slice(0, MINE_LIMIT),
    questions: asked,
    preference: { show: preference.show, organizationDefault: probe.settings.defaultPreference, anniversary: preference.anniversary, version: preference.version },
  };
});

const MAX_FEED_IDS = 100;

/**
 * The current rendition of each Recognition among `ids` the viewer may see on the wall, in the
 * order asked; for the intranet's Feed Entries. A viewer without `huvela.recognition.use` gets none.
 */
export const forFeed = defineQuery('recognition.forFeed', async (ctx, input: { ids: readonly Id[] }): Promise<{ readonly items: readonly RecognitionCard[] }> => {
  const ids = [...new Set(input.ids)].slice(0, MAX_FEED_IDS);
  if (ids.length === 0 || !ctx.can(RECOGNITION_USE)) return { items: [] };
  const rows = await ctx.tx.select().from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, ctx.organization.id), inArray(recognitionRecognition.id, ids)));
  const standings = await standingsOf(ctx, rows);
  const items: RecognitionCard[] = [];
  for (const id of ids) {
    const standing = standings.items.get(id);
    if (standing && standing.publication === 'public') items.push(cardOf(standings, standing));
  }
  return { items };
});

export interface ReceivedByInput {
  readonly personId: Id;
  /** Inclusive dates. */
  readonly period: { readonly from: LocalDate; readonly to: LocalDate };
}

/**
 * What a person received in a period that the viewer could already see (performance's self-review):
 * the person themself sees their own, anyone else what is public. No count is offered.
 */
export const receivedBy = defineQuery('recognition.receivedBy', async (ctx, input: ReceivedByInput): Promise<{ readonly items: readonly RecognitionCard[] }> => {
  if (!ctx.can(RECOGNITION_USE)) return { items: [] };
  if (LocalDate.compare(input.period.from, input.period.to) > 0) throw refuse('invalid_input', 'invalid_period', ['period']);
  const theirs = ctx.tx.select({ id: recognitionRecipient.recognitionId }).from(recognitionRecipient)
    .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), eq(recognitionRecipient.personId, input.personId)));
  const rows = await ctx.tx.select().from(recognitionRecognition)
    .where(and(
      eq(recognitionRecognition.organizationId, ctx.organization.id),
      inArray(recognitionRecognition.id, theirs),
      gte(recognitionRecognition.givenAt, Instant.startOfDay(input.period.from, TimeZone.utc)),
      lt(recognitionRecognition.givenAt, Instant.startOfDay(LocalDate.addDays(input.period.to, 1), TimeZone.utc)),
    ))
    .orderBy(desc(recognitionRecognition.givenAt), desc(recognitionRecognition.id));
  const standings = await standingsOf(ctx, rows);
  return { items: rows.map(row => standings.items.get(row.id)!).filter(standing => standing.visible).map(standing => cardOf(standings, standing)) };
});
