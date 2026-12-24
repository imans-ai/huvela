/**
 * The Read Confirmation at an enrolled kiosk (ADR 0142 as amended, ADR 0173): a worker without a
 * sign-in presents their Worker PIN at a kiosk and confirms a confirmation-required announcement
 * addressed to them, with the method `kiosk`.
 *
 * - The Device Capability `intranet.read_confirmation` fits a `kiosk` and identifies a worker. Only
 *   a device principal enrolled with it may call these: anyone else, a Notice Screen and a revoked
 *   Device are refused with `no_permission` before anything is read.
 * - Every call presents the worker's identifier and PIN again and runs the identification ceremony
 *   of `devices` inside the command: the kiosk keeps no session for a worker. A refusal of the
 *   ceremony is answered, never thrown, so that the attempt counts toward the locks.
 * - `kioskConfirmations(ctx, { code, pin, locale? })` lists what the identified worker still has to
 *   confirm, with the text to read. Looking records nothing: the Device is shared.
 * - `confirmReading` with `worker` (in `./reading.ts`) records the confirmation, the Device and,
 *   because a confirmation at a kiosk implies an open, the first open of the version.
 *
 * `devices` proves only that this person presented the PIN at this Device; the confirmation is
 * the intranet's. Not here: the kiosk's after-punch prompt, which waits for the time clock's kiosk.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type Refusal, identify, requireDeviceCapability } from '../../../kernel/devices';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { findSpace } from '../spaces/spaces';
import { findPublication } from '../publications/announcements';
import { variantsOf, versionsOf } from '../publications/content';
import { pickVariant } from '../publications/domain/model';
import { intranetIssuer } from '../publications/schema';
import { type Subject, canSee, subjectOf } from '../publications/visibility';
import { pendingOf } from './mine';
import { intranetAnnouncement, intranetReadConfirmationRequest } from './schema';

/** The Device Capability of the kiosk Read Confirmation. */
export const READ_CONFIRMATION_CAPABILITY = 'intranet.read_confirmation';

/** What the worker presents at the kiosk with every call: their identifier (typed or from a badge) and PIN. */
export interface KioskWorker {
  /** The Registration Number, typed or read from a badge. */
  readonly code: string;
  readonly pin: string;
}

/** The worker a kiosk identified, as the Read Confirmation needs them. */
export interface KioskReader {
  readonly personId: Id;
  readonly deviceId: Id;
  readonly subject: Subject;
}

/**
 * Identifies the worker at a kiosk enrolled for the Read Confirmation: the reader, or the refusal
 * of the ceremony. Refused with `no_permission` for anything but such a kiosk.
 */
export async function kioskReader(ctx: CommandContext, worker: KioskWorker): Promise<KioskReader | Refusal> {
  await requireDeviceCapability(ctx, READ_CONFIRMATION_CAPABILITY);
  const identification = await identify(ctx, { code: worker.code, pin: worker.pin });
  if (identification.outcome === 'refused') return identification;
  return { personId: identification.personId, deviceId: identification.deviceId, subject: await subjectOf(ctx, identification.personId) };
}

/** One announcement the identified worker still has to confirm, with the text to read on the kiosk. */
export interface KioskAnnouncement {
  readonly publicationId: Id;
  readonly title: string;
  readonly bodyHtml: string;
  readonly issuer: string | null;
  readonly dueOn: LocalDate;
  /** The number of the version shown, and its language variant: send both back to confirm. */
  readonly versionNumber: number;
  readonly locale: string;
  /** The variant is not in the language asked for. */
  readonly fallback: boolean;
  /** The request's version, for `If-Match`. */
  readonly requestVersion: number;
  /** The notice stamped on the request: the manager and the publishing team see whether it was opened and confirmed (else only confirmed). */
  readonly shared: boolean;
  /** A Policy Document is linked: its Acceptance is given elsewhere, never at this kiosk. */
  readonly policyLinked: boolean;
}

export interface KioskConfirmationsInput extends KioskWorker {
  /** The language the worker chose on the kiosk. */
  readonly locale?: string | null;
}

/** What the kiosk shows the identified worker, or why the ceremony refused. */
export type KioskConfirmations
  = | { readonly outcome: 'identified'; readonly items: readonly KioskAnnouncement[] }
    | Refusal;

/**
 * What the worker the kiosk identifies still has to confirm, by due date: each announcement's
 * version readers get, in the language asked for when it has it. Records the identification
 * attempt and nothing else.
 */
export const kioskConfirmations = defineCommand('intranet.kioskConfirmations', async (ctx, input: KioskConfirmationsInput): Promise<KioskConfirmations> => {
  const reader = await kioskReader(ctx, input);
  if ('outcome' in reader) return reader;
  const pending = await pendingOf(ctx, reader.personId);
  if (pending.length === 0) return { outcome: 'identified', items: [] };
  const requests = await ctx.tx.select({ id: intranetReadConfirmationRequest.id, version: intranetReadConfirmationRequest.version })
    .from(intranetReadConfirmationRequest)
    .where(and(eq(intranetReadConfirmationRequest.organizationId, ctx.organization.id), inArray(intranetReadConfirmationRequest.id, pending.map(item => item.requestId))));
  const versions = new Map(requests.map(row => [row.id, row.version]));
  const items: KioskAnnouncement[] = [];
  for (const item of pending) {
    const row = await findPublication(ctx, item.publicationId);
    const space = await findSpace(ctx, row.spaceId);
    if (!(await canSee(ctx, reader.subject, row, { official: true, space })).visible || row.publishedVersionId === null) continue;
    const [asks] = await ctx.tx.select({ policyId: intranetAnnouncement.policyId }).from(intranetAnnouncement)
      .where(and(eq(intranetAnnouncement.organizationId, ctx.organization.id), eq(intranetAnnouncement.publicationId, row.id)));
    const version = (await versionsOf(ctx, row.id)).find(entry => entry.id === row.publishedVersionId);
    if (!version) continue;
    const picked = pickVariant((await variantsOf(ctx, [version.id])).get(version.id) ?? [], { locale: input.locale ?? null, authoritative: version.authoritativeLocale });
    const [issuer] = row.issuerId
      ? await ctx.tx.select({ name: intranetIssuer.name }).from(intranetIssuer).where(and(eq(intranetIssuer.organizationId, ctx.organization.id), eq(intranetIssuer.id, row.issuerId)))
      : [];
    items.push({
      publicationId: row.id,
      title: picked?.variant.title ?? '',
      bodyHtml: picked?.variant.bodyHtml ?? '',
      issuer: issuer?.name ?? null,
      dueOn: item.dueOn,
      versionNumber: version.number,
      locale: picked?.variant.locale ?? version.authoritativeLocale,
      fallback: picked?.fallback ?? false,
      requestVersion: versions.get(item.requestId) ?? 1,
      shared: item.shared,
      policyLinked: (asks?.policyId ?? null) !== null,
    });
  }
  return { outcome: 'identified', items };
});
