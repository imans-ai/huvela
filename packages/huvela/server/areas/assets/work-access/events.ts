/**
 * The events the work-access group publishes. Names carry no underscore (the outbox's rule), so the
 * log's `assets.work_access.*` are `assets.workAccess.*`. Data holds references and codes, never an
 * account identifier or a note.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const reference = z.object({ accessId: Id.schema, relationshipId: Id.schema, workResourceId: Id.schema });

/** A Work Access was confirmed active by a person or a provider. */
export const workAccessActivated = defineEventType('assets.workAccess.activated.v1', reference);
/** Its removal was confirmed. */
export const workAccessRemoved = defineEventType('assets.workAccess.removed.v1', reference);
/** Its removal failed; it stays open and visible until resolved. */
export const workAccessRemovalFailed = defineEventType('assets.workAccess.removalFailed.v1', reference);
