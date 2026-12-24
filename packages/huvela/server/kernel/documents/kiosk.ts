/**
 * An Acceptance given at an enrolled kiosk (ADR 0173): a worker without a Host
 * session acknowledges a text after presenting their Worker PIN, and the Acceptance records the
 * method `kiosk_pin` and the Device.
 *
 * - Only a device principal of a kiosk holding a capability that identifies a worker may call these
 *   (the `devices` module refuses anyone else with `no_permission`). Every call presents the
 *   worker's identifier and PIN again and runs the identification ceremony inside the command: the
 *   kiosk keeps no session for a worker, and a request in the input proves nothing by itself. A
 *   refusal of the ceremony (PIN not recognised, a lock, no PIN yet) is answered, never thrown, so
 *   the attempt counts toward the locks.
 * - The identified worker may see and accept only their own requests; anyone else's is not found
 *   (to show) or refused (to accept), as in the app.
 * - Only the `acknowledgement` level (`KIOSK_LEVELS`): a signature is never given with a PIN. The
 *   same version may be acknowledged again later from a Host session through a new request.
 * - The checks of the app apply: the version still in force, the hash of what the kiosk showed,
 *   the confirmation, the request's version last read.
 *
 * `devices` proves only that this person presented the PIN at this Device; the Acceptance and its
 * Evidence stay here. Which requests a kiosk offers is the calling area's choice (the Time
 * Statement): it knows the request it opened.
 */
import { type Refusal, identify } from '../devices';
import { HuvelaError } from '../errors';
import { type CommandContext, defineCommand } from '../http';
import type { Id } from '../ids';
import {
  type AcceptanceRequestView, type AcceptanceToShow, auditAccepted, ensureAcceptable, lockRequest, recordAcceptance, refuse, requestViews, showRequest,
} from './acceptance';
import { KIOSK_LEVELS } from './domain/acceptance';

/** What the worker presents at the kiosk with every call: their identifier (typed or from a badge) and PIN. */
export interface KioskWorker {
  /** The Registration Number, typed or read from a badge. */
  readonly code: string;
  readonly pin: string;
}

export interface KioskShowInput extends KioskWorker {
  readonly requestId: Id;
  readonly locale?: string | null;
}

export interface KioskAcceptInput extends KioskWorker {
  readonly requestId: Id;
  /** The SHA-256 of the text the kiosk showed (from `kioskAcceptanceToShow`). */
  readonly contentHash: string;
  readonly locale?: string | null;
  /** The worker ticked the statement. */
  readonly confirmed: boolean;
}

/** The text a kiosk shows the identified worker, or why the ceremony refused. */
export type KioskToShow
  = | { readonly outcome: 'identified'; readonly shown: AcceptanceToShow }
    | Refusal;

/** The acknowledgement recorded, or why the ceremony refused. */
export type KioskAcceptance
  = | { readonly outcome: 'accepted'; readonly request: AcceptanceRequestView }
    | Refusal;

const notFound = () => new HuvelaError('not_found', { params: { subject: 'acceptance_request' }, message: 'documents: no acceptance request' });

/** Refuses a level a kiosk does not record. */
function kioskLevel(level: AcceptanceRequestView['level']): void {
  if (!KIOSK_LEVELS.includes(level)) throw refuse('domain_rule_violated', 'kiosk_acknowledgement_only', ['requestId']);
}

/** The principal id kept as the Acceptance's Host User: the kiosk's own (`device:<id>`). */
function principalOf(ctx: CommandContext, deviceId: Id): string {
  return ctx.actor.kind === 'machine' ? ctx.actor.principalId : `device:${deviceId}`;
}

/**
 * What a kiosk shows the worker it identifies for one of their requests: the exact text, the
 * statement in the locale asked for and the hash to send back. Records the identification attempt.
 */
export const kioskAcceptanceToShow = defineCommand('documents.kioskAcceptanceToShow', async (ctx, input: KioskShowInput): Promise<KioskToShow> => {
  const identification = await identify(ctx, { code: input.code, pin: input.pin });
  if (identification.outcome === 'refused') return identification;
  const row = await lockRequest(ctx, input.requestId);
  if (row.personId !== identification.personId) throw notFound();
  kioskLevel(row.level);
  return { outcome: 'identified', shown: await showRequest(ctx, row, input.locale ?? null) };
});

/**
 * Records that the worker the kiosk identifies acknowledged one of their requests (send the
 * request's version last read): method `kiosk_pin`, the Device, the hash shown, the statement.
 * Refused above `acknowledgement`, for another worker's request, or from anything but a kiosk that
 * identifies workers.
 */
export const acceptAtKiosk = defineCommand('documents.acceptAtKiosk', async (ctx, input: KioskAcceptInput): Promise<KioskAcceptance> => {
  const identification = await identify(ctx, { code: input.code, pin: input.pin });
  if (identification.outcome === 'refused') return identification;
  const row = await lockRequest(ctx, input.requestId);
  if (row.personId !== identification.personId) throw refuse('no_access', 'acceptance_not_yours', ['requestId']);
  ctx.expectVersion(row.version);
  kioskLevel(row.level);
  await ensureAcceptable(ctx, row, input);
  const { id, updated } = await recordAcceptance(ctx, row, {
    hostUserId: principalOf(ctx, identification.deviceId),
    locale: input.locale ?? null,
    deviceId: identification.deviceId,
  });
  await auditAccepted(ctx, row, id, { atKiosk: true });
  const [view] = await requestViews(ctx, [updated]);
  return { outcome: 'accepted', request: view! };
});
