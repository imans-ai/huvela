/**
 * Where each Recognition stands for the viewer, and its card: the one place every read and command
 * applies the publication rule (`domain/publication.ts`) to stored rows.
 *
 * For a batch of rows it reads the recipients' parts, their preferences, who has a Host User, the
 * Organization's settings and whom a Visibility Restriction hides from the viewer, and decides each
 * part as it stands today, the publication and the viewer's role. The card holds nothing more than
 * the viewer may see: no count of any kind, and "a colleague" for a person the viewer may not name.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../kernel/access';
import type { CatalogLabels } from '../../kernel/catalog';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import type { Instant } from '../../kernel/time';
import type { PartState, RecognitionState, RequestedAudience } from './domain/model';
import { type Publication, type Role, effectivePart, effectivePreference, publicationOf, visibleTo } from './domain/publication';
import { type PersonRef, linkedPersons, personRefs } from './people';
import { preferencesOf } from './preferences';
import { recognitionRecipient, recognitionRecognition } from './schema';
import { type RecognitionSettings, settingsOf } from './settings';

export type RecognitionRow = typeof recognitionRecognition.$inferSelect;
export type RecipientRow = typeof recognitionRecipient.$inferSelect;

export interface Part {
  readonly personId: Id;
  readonly stored: PartState;
  /** As it stands today: a waiting part applies the preference once the recipient has a Host User. */
  readonly effective: PartState;
}

export interface Standing {
  readonly row: RecognitionRow;
  readonly parts: readonly Part[];
  readonly publication: Publication;
  readonly role: Role;
  readonly visible: boolean;
}

export interface Standings {
  readonly viewer: Id | null;
  readonly settings: RecognitionSettings;
  readonly items: ReadonlyMap<Id, Standing>;
  readonly refs: ReadonlyMap<Id, PersonRef>;
}

export async function recipientsOf(ctx: OperationContext, ids: readonly Id[]): Promise<RecipientRow[]> {
  if (ids.length === 0) return [];
  return ctx.tx.select().from(recognitionRecipient)
    .where(and(eq(recognitionRecipient.organizationId, ctx.organization.id), inArray(recognitionRecipient.recognitionId, [...new Set(ids)])));
}

/**
 * The standing of each row for the viewer. With `veil: false` (inside a command deciding an
 * event) nobody counts as restricted: each reader's own visibility is decided again when they read.
 */
export async function standingsOf(ctx: OperationContext, rows: readonly RecognitionRow[], options: { readonly veil?: boolean } = {}): Promise<Standings> {
  const viewer = await linkedPersonOf(ctx);
  const settings = await settingsOf(ctx);
  const recipients = await recipientsOf(ctx, rows.map(row => row.id));
  const recipientIds = [...new Set(recipients.map(item => item.personId))];
  const participantIds = [...new Set([...rows.map(row => row.authorPersonId), ...recipientIds])];
  const [preferences, linked, named] = await Promise.all([
    preferencesOf(ctx, recipientIds),
    linkedPersons(ctx, recipientIds),
    personRefs(ctx, participantIds),
  ]);
  const restricted = options.veil === false ? new Set<Id>() : named.restricted;
  const byRecognition = new Map<Id, RecipientRow[]>();
  for (const item of recipients) byRecognition.set(item.recognitionId, [...(byRecognition.get(item.recognitionId) ?? []), item]);
  const items = new Map<Id, Standing>();
  for (const row of rows) {
    const own = (byRecognition.get(row.id) ?? []).sort((a, b) => (a.id < b.id ? -1 : 1));
    const parts = own.map((item) => {
      const preference = effectivePreference({ chosen: preferences.get(item.personId)?.show ?? null, organizationDefault: settings.defaultPreference, restricted: restricted.has(item.personId) });
      return {
        personId: item.personId,
        stored: item.publication,
        effective: effectivePart({ state: item.publication, audience: row.audience, preference, linked: linked.has(item.personId) }),
      };
    });
    const publication = publicationOf({
      state: row.state,
      audience: row.audience,
      parts: parts.map(part => part.effective),
      wallOn: settings.wallOn,
      restricted: restricted.has(row.authorPersonId) || parts.some(part => restricted.has(part.personId)),
    });
    const role: Role = viewer === null ? 'colleague' : viewer === row.authorPersonId ? 'author' : parts.some(part => part.personId === viewer) ? 'recipient' : 'colleague';
    items.set(row.id, { row, parts, publication, role, visible: visibleTo(publication, role) });
  }
  return { viewer, settings, items, refs: named.refs };
}

/** A Recognition as a screen, the intranet's feed and a self-review show it. */
export interface RecognitionCard {
  readonly id: Id;
  readonly givenAt: Instant;
  readonly author: PersonRef;
  readonly recipients: readonly PersonRef[];
  readonly value: { readonly code: string; readonly labels: CatalogLabels; readonly labelKey: string | null } | null;
  readonly message: string | null;
  readonly audience: RequestedAudience;
  readonly role: Role;
  /** For the author and the recipients; a colleague only ever sees `public`. */
  readonly publication: Publication;
  /** The viewer's own part, when they are a recipient. */
  readonly myPart: PartState | null;
  readonly state: RecognitionState;
  readonly version: number;
}

const unknownPerson = (personId: Id): PersonRef => ({ personId, name: null, initials: '', restricted: true });

export function cardOf(standings: Standings, standing: Standing): RecognitionCard {
  const { row } = standing;
  const ref = (personId: Id) => standings.refs.get(personId) ?? unknownPerson(personId);
  return {
    id: row.id,
    givenAt: row.givenAt,
    author: ref(row.authorPersonId),
    recipients: standing.parts.map(part => ref(part.personId)),
    value: row.valueCode ? { code: row.valueCode, labels: row.valueLabels ?? {}, labelKey: row.valueLabelKey } : null,
    message: row.message,
    audience: row.audience,
    role: standing.role,
    publication: standing.publication,
    myPart: standing.role === 'recipient' ? standing.parts.find(part => part.personId === standings.viewer)?.effective ?? null : null,
    state: row.state,
    version: row.version,
  };
}

/** One Recognition of the Organization, or `null`; whether the viewer may see it is the caller's `standingsOf`. */
export async function findRecognition(ctx: OperationContext, id: Id, options: { readonly lock?: boolean } = {}): Promise<RecognitionRow | null> {
  const query = ctx.tx.select().from(recognitionRecognition)
    .where(and(eq(recognitionRecognition.organizationId, ctx.organization.id), eq(recognitionRecognition.id, id)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}
