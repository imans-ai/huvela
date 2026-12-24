/**
 * The facts behind `checkPublication`'s warnings: whom the current version reaches on its
 * publication date, the Issuer's working hours, other announcements for the same Audience that day.
 * `domain/warnings.ts` decides; this gathers.
 */
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { findSpace } from '../spaces/spaces';
import { findVersion, variantsOf } from './content';
import { attachmentsOfVersion } from './attachments';
import { imagesWithoutAltText } from './domain/attachments';
import { dayOf, outsideWorkingHours } from './domain/timing';
import { type PublicationWarning, publicationWarnings } from './domain/warnings';
import { findIssuer } from './issuers';
import { reachOf } from './reach';
import { intranetPublication } from './schema';
import type { PublicationRow } from './visibility';
import { asksOf } from '../announcements/settings';

/** The time zone an announcement's day and working hours are read in: its Issuer's Legal Entity's, else the author's, else UTC. */
export async function issuerZone(ctx: OperationContext, row: Pick<PublicationRow, 'issuerId' | 'authorPersonId'>, on: LocalDate): Promise<TimeZone> {
  const issuer = row.issuerId ? await findIssuer(ctx, row.issuerId) : null;
  let legalEntityId: Id | null = issuer?.legalEntityId ?? null;
  if (!legalEntityId && row.authorPersonId) legalEntityId = (await relationshipFacts(ctx, { on, personIds: [row.authorPersonId] }))[0]?.legalEntityId ?? null;
  return legalEntityId ? (await getLegalEntity(ctx, { id: legalEntityId })).timeZone : TimeZone.utc;
}

/** Other announcements for the same Audience in the same Space that publish on `day`. */
async function collisions(ctx: OperationContext, row: PublicationRow, audienceVersionId: Id | null, day: LocalDate, zone: TimeZone): Promise<number> {
  const others = await ctx.tx.select({ publishedAt: intranetPublication.publishedAt, scheduledAt: intranetPublication.scheduledAt }).from(intranetPublication).where(and(
    eq(intranetPublication.organizationId, ctx.organization.id),
    eq(intranetPublication.spaceId, row.spaceId),
    eq(intranetPublication.kind, 'announcement'),
    ne(intranetPublication.id, row.id),
    inArray(intranetPublication.lifecycle, ['published', 'scheduled', 'in_review']),
    audienceVersionId === null ? isNull(intranetPublication.audienceVersionId) : eq(intranetPublication.audienceVersionId, audienceVersionId),
  ));
  return others.filter((other) => {
    const at = other.scheduledAt ?? other.publishedAt;
    return at !== null && dayOf(at, zone) === day;
  }).length;
}

export interface PublicationCheck {
  /** People the current version addresses on its publication date. */
  readonly addressed: number;
  readonly warnings: readonly PublicationWarning[];
}

/** The warnings of the current version, published at `at`. */
export async function warningsOf(ctx: OperationContext, row: PublicationRow, input: { readonly at: Instant }): Promise<PublicationCheck> {
  const version = await findVersion(ctx, row.currentVersionId!);
  const space = await findSpace(ctx, row.spaceId);
  const zone = await issuerZone(ctx, row, Instant.inZone(input.at, TimeZone.utc).date);
  const on = dayOf(input.at, TimeZone.utc);
  const reach = await reachOf(ctx, { space, audienceVersionId: version.audienceVersionId, on });
  const variants = (await variantsOf(ctx, [version.id])).get(version.id) ?? [];
  const asks = await asksOf(ctx, row.id);
  return {
    addressed: reach.addressed.length,
    warnings: publicationWarnings({
      addressed: reach.addressed.length,
      outsideSpace: reach.outsideSpace,
      category: version.category,
      outsideWorkingHours: outsideWorkingHours(input.at, zone),
      collisions: await collisions(ctx, row, version.audienceVersionId, dayOf(input.at, zone), zone),
      countries: reach.countries,
      variants: variants.length,
      confirmationRequired: asks.confirmationRequired,
      policyLinked: asks.policyId !== null,
      imagesWithoutAltText: imagesWithoutAltText(await attachmentsOfVersion(ctx, version.id)),
    }),
  };
}
