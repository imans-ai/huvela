/**
 * Mentions of people: Persons only, at most ten in a post or comment, no mass mention. A mention is
 * stored as a side row and rendered as a chip for viewers; it is plain text, and notifies nobody,
 * when the person cannot see the content, is hidden by a Visibility Restriction or has left.
 * Recipients are decided by the visibility rule when the notice is sent.
 *
 * - `writeMentions(ctx, { publication, commentId, personIds, ... })`: stores the new ones and
 *   notifies who may be told, unless the content is held for review.
 * - `mentionsOf(ctx, publicationId)`: every mention of a Publication and its comments, as labels.
 * - `mentionCandidates(ctx, { publicationId?, text })`: people a writer may mention: found through
 *   the people port's search and kept only when they can see the Space.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { excerptOf } from '../publications/domain/model';
import { INTRANET_POST, intranetToday, publicationKind } from '../publications/kinds';
import { type PersonLabel, personLabels } from '../publications/names';
import { type PublicationRow, canSee, openSpaces, subjectOf } from '../publications/visibility';
import { MAX_MENTIONS, mentionOutcome } from './domain/model';
import { noPermission } from '../publications/errors';
import { refuse } from './errors';
import { intranetMention } from './schema';
import { mentionType } from './signals';
import { findPublicationRow } from './targets';

export interface MentionView {
  readonly person: PersonLabel;
  /** A chip that links to the directory card; plain text otherwise. */
  readonly chip: boolean;
  /** The comment that names the person; `null` for the post itself. */
  readonly commentId: Id | null;
}

/** The distinct, valid mention ids a form sent. */
export function cleanMentions(personIds: readonly Id[] | null | undefined): Id[] {
  const ids = [...new Set(personIds ?? [])];
  if (ids.length > MAX_MENTIONS) throw refuse('invalid_input', 'too_many_mentions', ['mentions'], { max: MAX_MENTIONS });
  return ids;
}

/** Stores the mentions not yet stored for this post or comment and tells those who may be told. */
export async function writeMentions(ctx: CommandContext, input: {
  readonly publication: PublicationRow;
  readonly commentId: Id | null;
  readonly personIds: readonly Id[];
  readonly authorPersonId: Id;
  readonly excerpt: string;
  /** Held content tells nobody yet. */
  readonly notify: boolean;
}): Promise<void> {
  if (input.personIds.length === 0) return;
  const stored = await ctx.tx.select({ personId: intranetMention.personId, commentId: intranetMention.commentId }).from(intranetMention)
    .where(and(eq(intranetMention.organizationId, ctx.organization.id), eq(intranetMention.publicationId, input.publication.id)));
  const fresh = input.personIds.filter(personId => !stored.some(row => row.personId === personId && row.commentId === input.commentId));
  if (fresh.length === 0) return;
  const known: Id[] = [];
  for (const personId of fresh) {
    if ((await people(ctx).relationshipHistory(ctx, { personId })).length > 0) known.push(personId);
    else throw refuse('invalid_input', 'unknown_person', ['mentions']);
  }
  const rows = await ctx.tx.insert(intranetMention).values(known.map(personId => ({
    organizationId: ctx.organization.id,
    publicationId: input.publication.id,
    commentId: input.commentId,
    personId,
  }))).returning({ id: intranetMention.id });
  await recordAuditEvent(ctx, {
    action: 'intranet.mentions.added',
    subject: { kind: publicationKind, id: input.publication.id },
    changes: rows.map(row => ({ table: intranetMention, id: row.id, fields: [intranetMention.commentId] })),
  });
  if (!input.notify) return;
  const labels = await personLabels(ctx, [...known, input.authorPersonId]);
  const recipients: { personId: Id }[] = [];
  for (const personId of known) {
    const label = labels.get(personId);
    const visible = (await canSee(ctx, await subjectOf(ctx, personId), input.publication)).visible;
    if (label && mentionOutcome({ self: personId === input.authorPersonId, standing: label.standing, canSee: visible }) === null) recipients.push({ personId });
  }
  if (recipients.length === 0) return;
  await emit(ctx, {
    type: mentionType,
    recipients,
    subject: { kind: publicationKind, id: input.publication.id },
    params: { author: labels.get(input.authorPersonId)?.name ?? '—', excerpt: excerptOf(input.excerpt, 120) || '—' },
    key: `intranet.mention:${input.commentId ?? input.publication.id}`,
  });
}

/** Every mention of a Publication and its comments, as the viewer sees them. */
export async function mentionsOf(ctx: OperationContext, publication: PublicationRow): Promise<MentionView[]> {
  const rows = await ctx.tx.select().from(intranetMention)
    .where(and(eq(intranetMention.organizationId, ctx.organization.id), eq(intranetMention.publicationId, publication.id)));
  if (rows.length === 0) return [];
  const labels = await personLabels(ctx, rows.map(row => row.personId));
  const views: MentionView[] = [];
  const seen = new Map<Id, boolean>();
  for (const row of rows) {
    const label = labels.get(row.personId);
    if (!label) continue;
    let visible = seen.get(row.personId);
    if (visible === undefined) {
      visible = (await canSee(ctx, await subjectOf(ctx, row.personId), publication)).visible;
      seen.set(row.personId, visible);
    }
    views.push({ person: label, chip: mentionOutcome({ self: false, standing: label.standing, canSee: visible }) === null, commentId: row.commentId });
  }
  return views;
}

const CANDIDATES = 8;

/** People a writer may mention in a Publication (or, without one, in the Mural): who can see it. */
export const mentionCandidates = defineQuery('intranet.mentionCandidates', async (ctx, input: { publicationId?: Id | null; spaceId?: Id | null; text: string }): Promise<{ items: readonly PersonLabel[] }> => {
  if (!ctx.can(INTRANET_POST)) throw noPermission(INTRANET_POST);
  const text = input.text.trim();
  if (text.length < 2) return { items: [] };
  const self = await linkedPersonOf(ctx);
  const matches = await people(ctx).search(ctx, { text, on: intranetToday(ctx), limit: CANDIDATES * 3 });
  const publication = input.publicationId ? await findPublicationRow(ctx, input.publicationId) : null;
  const spaceId = publication?.spaceId ?? input.spaceId ?? null;
  const ids: Id[] = [];
  for (const match of matches) {
    if (ids.length >= CANDIDATES || match.personId === self || ids.includes(match.personId)) continue;
    const subject = await subjectOf(ctx, match.personId);
    const visible = publication
      ? (await canSee(ctx, subject, publication)).visible
      : spaceId
        ? (await openSpaces(ctx, subject)).has(spaceId)
        : false;
    if (visible) ids.push(match.personId);
  }
  const labels = await personLabels(ctx, ids);
  return { items: ids.map(id => labels.get(id)!).filter(label => label.standing === 'current') };
});
