/**
 * The Acceptances a Person gave, for a module that cites one as proof (the governance area's
 * consent records): which Document and version, when, at which Legal Entity. Acceptances of a
 * Document of a sensitive Data Class are left out, so a title of that class is never returned
 * without the access projection; such a Document is never the proof of a consent.
 */
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { DataClass } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { Instant } from '../time';
import { acceptance, document } from './schema';

export interface GivenAcceptance {
  readonly id: Id;
  readonly documentId: Id;
  readonly documentTitle: string | null;
  readonly versionId: Id;
  readonly legalEntityId: Id;
  readonly acceptedAt: Instant;
}

/** The classes that are not sensitive. */
const OPEN_CLASSES: DataClass[] = ['directory', 'employment', 'personal_identity', 'time', 'performance', 'recruitment'];

/** The Person's Acceptances of Documents of a non-sensitive class, newest first; one by id when `acceptanceId` is given. */
export async function acceptancesGivenBy(ctx: OperationContext, input: { personId: Id; acceptanceId?: Id }): Promise<GivenAcceptance[]> {
  return ctx.tx.select({
    id: acceptance.id,
    documentId: acceptance.documentId,
    documentTitle: document.title,
    versionId: acceptance.versionId,
    legalEntityId: acceptance.legalEntityId,
    acceptedAt: acceptance.acceptedAt,
  }).from(acceptance)
    .innerJoin(document, and(eq(document.organizationId, acceptance.organizationId), eq(document.id, acceptance.documentId)))
    .where(and(
      eq(acceptance.organizationId, ctx.organization.id),
      eq(acceptance.personId, input.personId),
      input.acceptanceId ? eq(acceptance.id, input.acceptanceId) : undefined,
      inArray(acceptance.dataClass, OPEN_CLASSES),
    ))
    .orderBy(desc(acceptance.acceptedAt), desc(acceptance.id));
}
