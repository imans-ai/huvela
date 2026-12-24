/**
 * The keys of operation group `rounds`: subject kinds, due work and outbox events. Internal to the
 * area; the entry point re-exports what composition and other modules need.
 */
import { z } from 'zod';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';
import { defineWorkKind } from '../../../kernel/scheduler';

export const roundKind = defineSubjectKind('climate_round');
export const seriesKind = defineSubjectKind('climate_series');

/** Opens a scheduled Round at its opening instant. */
export const openRoundWork = defineWorkKind('climate.openRound', z.object({ roundId: Id.schema }));
/** Closes an open Round at its closing instant and computes its one Release. */
export const closeRoundWork = defineWorkKind('climate.closeRound', z.object({ roundId: Id.schema }));

/** A Round opened (references only). */
export const roundOpened = defineEventType('climate.round.opened.v1', z.object({ roundId: Id.schema }));
/** A Round closed and its one Release was computed: `released` or `insufficient`. */
export const roundReleased = defineEventType('climate.round.released.v1', z.object({
  roundId: Id.schema,
  outcome: z.enum(['released', 'insufficient', 'closed']),
}));
