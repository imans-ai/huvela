/**
 * The privacy module's Work Kinds (ADR 0012): the sweep that proposes disposal on the day records
 * fall due, and the execution of an approved batch. Handlers are registered from the module's
 * composition file (`registerPrivacy`).
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineWorkKind } from '../scheduler';

/** Proposes a disposal batch of whatever is due, on the day a record falls due. */
export const sweepWork = defineWorkKind('privacy.sweep', z.object({}));

/** Executes an approved disposal batch, right after its approval commits. */
export const disposeWork = defineWorkKind('privacy.dispose', z.object({ batchId: Id.schema }));
