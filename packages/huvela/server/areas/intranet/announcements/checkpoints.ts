/**
 * Readership checkpoints: at day 3, day 7, the due date and the expiry, a breakdown of one
 * version's readership by Legal Entity, Establishment and unit is frozen, with its cells already
 * suppressed (under five, and the next smallest when only one would be). An Audience under ten gets
 * no breakdown at all. The rows are immutable and never recomputed.
 */
import { and, asc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { scopesOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type CommandContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { UNKNOWN, relationshipFacts } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { intranetSpace } from '../spaces/schema';
import { findSpace } from '../spaces/spaces';
import { intranetToday, publicationKind } from '../publications/kinds';
import { reachOf } from '../publications/reach';
import { intranetPublication } from '../publications/schema';
import {
  type Cell, type Checkpoint, DIMENSIONS, type Dimension, type ReadershipCounts, ZERO_COUNTS, addTo, suppressCells,
} from './domain/readership';
import { attestedAmong, openedAmong, reachAmong } from './requests';
import { INTRANET_READERSHIP_VIEW } from './kinds';
import { asksRow } from './settings';
import { intranetReadConfirmation, intranetReadConfirmationRequest, intranetReadershipCheckpoint } from './schema';

/** Whole-Audience checkpoints cannot be trimmed to a viewer's scoped Grant. */
export const readershipCheckpoints = defineQuery('intranet.readershipCheckpoints', async (ctx, period: { from: LocalDate; to: LocalDate }) => {
  const { scopes } = await scopesOf(ctx, { capability: INTRANET_READERSHIP_VIEW });
  if (!scopes.some(scope => scope.legalEntityIds === null && scope.unitIds === null)) throw new HuvelaError('no_access');
  const checkpoint = intranetReadershipCheckpoint;
  const publication = intranetPublication;
  const space = intranetSpace;
  return ctx.tx.select({
    publicationId: publication.id,
    checkpoint: checkpoint.checkpoint,
    dimension: checkpoint.dimension,
    cells: checkpoint.cells,
  }).from(checkpoint)
    .innerJoin(publication, and(eq(publication.organizationId, checkpoint.organizationId), eq(publication.id, checkpoint.publicationId),
      eq(publication.publishedVersionId, checkpoint.versionId)))
    .innerJoin(space, and(eq(space.organizationId, publication.organizationId), eq(space.id, publication.spaceId)))
    .where(and(eq(checkpoint.organizationId, ctx.organization.id), eq(publication.lifecycle, 'published'),
      ne(space.kind, 'representatives_board'), ne(space.kind, 'welcome'),
      gte(publication.publishedAt, Instant.startOfDay(period.from, TimeZone.utc)),
      lt(publication.publishedAt, Instant.startOfDay(LocalDate.addDays(period.to, 1), TimeZone.utc))))
    .orderBy(asc(publication.publishedAt), asc(publication.id), asc(checkpoint.checkpoint), asc(checkpoint.dimension));
});

/** Freezes the breakdowns of one checkpoint. */
export async function onCheckpointDue(ctx: CommandContext, payload: { readonly publicationId: Id; readonly versionId: Id; readonly checkpoint: Checkpoint }): Promise<void> {
  const subject = { kind: publicationKind, id: payload.publicationId };
  const [row] = await ctx.tx.select().from(intranetPublication)
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.id, payload.publicationId)));
  if (!row || row.publishedVersionId === null) {
    await recordAuditEvent(ctx, { action: 'intranet.readership.checkpoint_skipped', subject, reason: 'not_published' });
    return;
  }
  const today = intranetToday(ctx);
  const asks = await asksRow(ctx, row.id);
  const contribution = new Map<Id, Partial<ReadershipCounts>>();
  if (asks?.confirmationRequired) {
    const requests = await ctx.tx.select().from(intranetReadConfirmationRequest).where(and(
      eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id),
      eq(intranetReadConfirmationRequest.versionId, payload.versionId),
      ne(intranetReadConfirmationRequest.state, 'superseded'),
    ));
    const personIds = requests.map(request => request.personId);
    const opened = await openedAmong(ctx, payload.versionId, personIds);
    const attested = await attestedAmong(ctx, payload.versionId, personIds);
    const reach = await reachAmong(ctx, personIds);
    const methods = requests.length > 0
      ? await ctx.tx.select({ requestId: intranetReadConfirmation.requestId, method: intranetReadConfirmation.method }).from(intranetReadConfirmation)
          .where(and(eq(intranetReadConfirmation.organizationId, ctx.organization.id), inArray(intranetReadConfirmation.requestId, requests.map(request => request.id))))
      : [];
    for (const request of requests) {
      const method = methods.find(item => item.requestId === request.id)?.method;
      contribution.set(request.personId, {
        addressed: 1,
        signIn: reach.get(request.personId) === 'personal' ? 1 : 0,
        opened: opened.has(request.personId) ? 1 : 0,
        confirmedPersonal: request.state === 'confirmed' && method !== 'kiosk' ? 1 : 0,
        confirmedKiosk: request.state === 'confirmed' && method === 'kiosk' ? 1 : 0,
        attested: attested.has(request.personId) ? 1 : 0,
        pending: request.state === 'pending' ? 1 : 0,
        notApplicable: request.state === 'not_applicable' ? 1 : 0,
      });
    }
  }
  else {
    const space = await findSpace(ctx, row.spaceId);
    const reach = await reachOf(ctx, { space, audienceVersionId: row.audienceVersionId, on: today });
    const opened = await openedAmong(ctx, payload.versionId, reach.addressed);
    const signIn = await reachAmong(ctx, reach.addressed);
    for (const personId of reach.addressed) contribution.set(personId, { addressed: 1, signIn: signIn.get(personId) === 'personal' ? 1 : 0, opened: opened.has(personId) ? 1 : 0 });
  }
  const personIds = [...contribution.keys()];
  const facts = personIds.length > 0 ? await relationshipFacts(ctx, { on: today, personIds }) : [];
  const first = new Map<Id, (typeof facts)[number]>();
  for (const item of [...facts].sort((a, b) => a.relationshipId.localeCompare(b.relationshipId))) if (!first.has(item.personId)) first.set(item.personId, item);
  const keyOf = (personId: Id, dimension: Dimension): string => {
    const fact = first.get(personId);
    if (!fact) return 'unknown';
    const value = dimension === 'legal_entity' ? fact.legalEntityId : dimension === 'establishment' ? fact.establishmentId : fact.unitId;
    return value === UNKNOWN ? 'unknown' : value;
  };
  const written: Id[] = [];
  for (const dimension of DIMENSIONS) {
    const byCell = new Map<string, ReadershipCounts>();
    for (const [personId, part] of contribution) {
      const key = keyOf(personId, dimension);
      byCell.set(key, addTo(byCell.get(key) ?? ZERO_COUNTS, part));
    }
    const cells: Cell[] = [...byCell.entries()].map(([key, counts]) => ({ key, counts }));
    const stored = suppressCells(cells);
    if (stored === null) continue;
    const [saved] = await ctx.tx.insert(intranetReadershipCheckpoint).values({
      organizationId: ctx.organization.id,
      publicationId: row.id,
      versionId: payload.versionId,
      checkpoint: payload.checkpoint,
      dimension,
      cells: stored,
    }).onConflictDoNothing().returning({ id: intranetReadershipCheckpoint.id });
    if (saved) written.push(saved.id);
  }
  await recordAuditEvent(ctx, {
    action: written.length > 0 ? 'intranet.readership.checkpoint_frozen' : 'intranet.readership.checkpoint_skipped',
    subject,
    reason: written.length > 0 ? payload.checkpoint : 'under_ten_addressed',
    changes: written.map(id => ({ table: intranetReadershipCheckpoint, id, fields: [intranetReadershipCheckpoint.checkpoint, intranetReadershipCheckpoint.dimension] })),
  });
}
