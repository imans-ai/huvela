/**
 * The group's due work (ADR 0012). Each condition is also computed when read (a reservation past
 * its date, a Custody past its expected return), so a stalled tick still shows it. Handlers re-read
 * state and are idempotent.
 *
 * - `assets.reservationExpiry`: the day after a reservation's last day; frees the Asset.
 * - `assets.returnGrace`: the grace period after a return-due line's date; opens one `not_returned`
 *   Asset Occurrence and tells the Custodians.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';

export const reservationExpiryWork = defineWorkKind('assets.reservationExpiry', z.object({ provisionId: Id.schema }));
export const returnGraceWork = defineWorkKind('assets.returnGrace', z.object({ returnDueId: Id.schema }));
