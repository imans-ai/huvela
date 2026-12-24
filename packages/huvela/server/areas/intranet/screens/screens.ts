/**
 * Notice Screens (ADR 0173): a Device of kind `notice_screen` in a common area, enrolled with the
 * Device Capability `intranet.notice_screen`, that shows the common-area announcements of its
 * declared Audience and nothing else.
 *
 * - `enrolNoticeScreen(ctx, { name, establishmentId, audience?, locale?, rotationSeconds? })`
 *   (`huvela.intranet.configure`): enrols the Device through the `devices` kernel and keeps the
 *   screen's Audience (by default the people of its Establishment), the language it shows and how
 *   long each announcement stays. Answers the Device's credential, this once, so it refuses an
 *   idempotency key.
 * - `screenFeed(ctx, {})`: the device principal of a Notice Screen reads the announcements it
 *   shows. A screen enrolled from the Devices page, without these settings, shows the common-area
 *   announcements of its Establishment's people in the default language.
 *
 * The screen's own predicate: a published, unexpired, unmoderated announcement marked
 * `common_area`, in the Company Space or a rule-bound Space, that addresses at least one member of
 * the screen's Audience today. A Notice Screen identifies nobody and never receives a PIN or
 * personal data: no comments, names, counts, authors, people's images or Feed Entries (the images
 * are dropped from the text). Reading the feed is not an open and records nothing.
 */
import { and, desc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineAudience, snapshotAudience } from '../../../kernel/audience';
import { type IssuedCredential, enrolDevice, requireDeviceCapability } from '../../../kernel/devices';
import { HuvelaError } from '../../../kernel/errors';
import { type Command, type CommandOptions, type Context, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { Instant, type LocalDate, TimeZone } from '../../../kernel/time';
import { intranetSpace } from '../spaces/schema';
import { variantsOf } from '../publications/content';
import { type Priority, isVariantLocale, pickVariant } from '../publications/domain/model';
import { intranetToday } from '../publications/kinds';
import { reachOf } from '../publications/reach';
import { intranetIssuer, intranetPublication, intranetPublicationVersion } from '../publications/schema';
import { INTRANET_CONFIGURE } from '../announcements/kinds';
import { intranetAnnouncement } from '../announcements/schema';
import { intranetNoticeScreen } from './schema';

/** The Device Capability of the Notice Screen: fits a `notice_screen`, identifies nobody. */
export const NOTICE_SCREEN_CAPABILITY = 'intranet.notice_screen';

export const noticeScreenKind = defineSubjectKind('intranet_notice_screen');

/** How long an announcement stays on screen: the default and the bounds, in seconds. */
export const ROTATION_SECONDS = { default: 20, min: 5, max: 300 } as const;

/** The most announcements a screen rotates through. */
export const SCREEN_ITEMS = 12;

/** The Space kinds whose common-area announcements may reach a screen: official speech only. */
const SCREEN_SPACE_KINDS = ['company', 'rule_bound'] as const;

const DEFAULT_LOCALE = 'pt-br';

type ScreenRow = typeof intranetNoticeScreen.$inferSelect;

/** A Notice Screen's settings as the intranet keeps them. */
export interface NoticeScreenView {
  readonly id: Id;
  readonly deviceId: Id;
  readonly establishmentId: Id;
  readonly audienceVersionId: Id;
  readonly locale: string;
  readonly rotationSeconds: number;
  readonly version: number;
}

/** What enrolment answers: the Device and its credential, shown this once, and the screen's settings. */
export interface EnrolledNoticeScreen extends IssuedCredential {
  readonly screen: NoticeScreenView;
}

export interface EnrolNoticeScreenInput {
  readonly name: string;
  readonly establishmentId: Id;
  /** An Audience definition (`audience` kernel); by default the people of the Establishment. */
  readonly audience?: unknown;
  readonly locale?: string | null;
  readonly rotationSeconds?: number | null;
}

const viewOf = (row: ScreenRow): NoticeScreenView => ({
  id: row.id,
  deviceId: row.deviceId,
  establishmentId: row.establishmentId,
  audienceVersionId: row.audienceVersionId,
  locale: row.locale,
  rotationSeconds: row.rotationSeconds,
  version: row.version,
});

function refuse(rule: string, field: string): HuvelaError {
  const i18nKey = `huvela.intranet.screens.errors.${rule}`;
  return new HuvelaError('invalid_input', { i18nKey, message: `intranet: ${rule}`, details: { rule, issues: [{ path: [field], code: rule, message: i18nKey }] } });
}

/** A command whose result holds a secret takes no idempotency key: its replay would keep the secret. */
function withoutReplay<I, O>(command: Command<I, O>): Command<I, O> {
  const guarded = (ctx: Context, input: I, options: CommandOptions = {}): Promise<O> => {
    if (options.idempotencyKey !== undefined) {
      return Promise.reject(new HuvelaError('invalid_input', {
        i18nKey: 'huvela.devices.errors.no_replay',
        message: `${command.operation} answers a secret once and takes no idempotency key`,
      }));
    }
    return command(ctx, input, options);
  };
  return Object.freeze(Object.assign(guarded, { operation: command.operation, kind: 'command' as const }));
}

/**
 * Enrols a Notice Screen for an Establishment in use, with its Audience, language and rotation.
 * Answers the Device's credential, this once.
 */
export const enrolNoticeScreen = withoutReplay(defineCommand('intranet.enrolNoticeScreen', async (ctx, input: EnrolNoticeScreenInput): Promise<EnrolledNoticeScreen> => {
  if (!ctx.can(INTRANET_CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: INTRANET_CONFIGURE }, message: `intranet: needs ${INTRANET_CONFIGURE}` });
  const locale = (input.locale ?? DEFAULT_LOCALE).toLowerCase();
  if (!isVariantLocale(locale)) throw refuse('unknown_locale', 'locale');
  const rotationSeconds = input.rotationSeconds ?? ROTATION_SECONDS.default;
  if (!Number.isInteger(rotationSeconds) || rotationSeconds < ROTATION_SECONDS.min || rotationSeconds > ROTATION_SECONDS.max) throw refuse('rotation_out_of_range', 'rotationSeconds');
  const issued = await enrolDevice(ctx, { name: input.name, establishmentId: input.establishmentId, kind: 'notice_screen', capabilities: [NOTICE_SCREEN_CAPABILITY] });
  const definition = input.audience ?? { groups: [[{ kind: 'establishment', values: [issued.device.establishmentId] }]] };
  const audience = await defineAudience(ctx, { definition, owner: 'intranet' });
  const [row] = await ctx.tx.insert(intranetNoticeScreen).values({
    organizationId: ctx.organization.id,
    deviceId: issued.device.id,
    establishmentId: issued.device.establishmentId,
    audienceVersionId: audience.version,
    locale,
    rotationSeconds,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'intranet.notice_screen.enrolled',
    subject: { kind: noticeScreenKind, id: row!.id, legalEntityId: issued.device.legalEntityId },
    changes: [{
      table: intranetNoticeScreen,
      id: row!.id,
      fields: [
        { column: intranetNoticeScreen.deviceId, to: issued.device.id },
        { column: intranetNoticeScreen.audienceVersionId, to: audience.version },
        { column: intranetNoticeScreen.locale, to: locale },
        { column: intranetNoticeScreen.rotationSeconds, to: rotationSeconds },
      ],
    }],
  });
  return { ...issued, screen: viewOf(row!) };
}));

/** One announcement on a Notice Screen: its text, who issued it and when, nothing about anyone. */
export interface ScreenAnnouncement {
  readonly id: Id;
  readonly title: string;
  readonly bodyHtml: string;
  /** The Issuer: the Organization, a Legal Entity, an Establishment or a unit, never a person. */
  readonly issuer: string | null;
  readonly priority: Priority;
  readonly publishedOn: LocalDate;
  readonly versionNumber: number;
  readonly locale: string;
}

/** What a Notice Screen shows. */
export interface ScreenFeedView {
  readonly screen: { readonly name: string; readonly locale: string; readonly rotationSeconds: number };
  readonly items: readonly ScreenAnnouncement[];
}

/** Images may show people: a screen shows the text only. */
const withoutImages = (html: string): string => html.replace(/<img\b[^>]*>/gi, '').replace(/<figure\b[^>]*>\s*<\/figure>/gi, '');

/** The Persons of the screen's Audience today. */
async function membersOf(ctx: OperationContext, row: ScreenRow | undefined, establishmentId: Id, on: LocalDate): Promise<Set<Id>> {
  if (row) return new Set(await snapshotAudience(ctx, { version: row.audienceVersionId, on }));
  const facts = await relationshipFacts(ctx, { on, predicates: [{ kind: 'establishment', values: [establishmentId] }] });
  return new Set(facts.map(item => item.personId));
}

/**
 * The announcements a Notice Screen shows, important ones first and then the newest: only for the
 * device principal of a Notice Screen (`no_permission` otherwise, a revoked Device included).
 */
export const screenFeed = defineQuery('intranet.screenFeed', async (ctx, _input: Record<string, never>): Promise<ScreenFeedView> => {
  const principal = await requireDeviceCapability(ctx, NOTICE_SCREEN_CAPABILITY);
  const [row] = await ctx.tx.select().from(intranetNoticeScreen)
    .where(and(eq(intranetNoticeScreen.organizationId, ctx.organization.id), eq(intranetNoticeScreen.deviceId, principal.deviceId)));
  const locale = row?.locale ?? DEFAULT_LOCALE;
  const screen = { name: principal.name, locale, rotationSeconds: row?.rotationSeconds ?? ROTATION_SECONDS.default };
  const on = intranetToday(ctx);
  const now = ctx.clock.now();
  const candidates = await ctx.tx.select({ publication: intranetPublication, space: intranetSpace, issuer: intranetIssuer.name })
    .from(intranetPublication)
    .innerJoin(intranetAnnouncement, and(eq(intranetAnnouncement.organizationId, intranetPublication.organizationId), eq(intranetAnnouncement.publicationId, intranetPublication.id)))
    .innerJoin(intranetPublicationVersion, and(eq(intranetPublicationVersion.organizationId, intranetPublication.organizationId), eq(intranetPublicationVersion.id, intranetPublication.publishedVersionId)))
    .innerJoin(intranetSpace, and(eq(intranetSpace.organizationId, intranetPublication.organizationId), eq(intranetSpace.id, intranetPublication.spaceId)))
    .leftJoin(intranetIssuer, and(eq(intranetIssuer.organizationId, intranetPublication.organizationId), eq(intranetIssuer.id, intranetPublication.issuerId)))
    .where(and(
      eq(intranetPublication.organizationId, ctx.organization.id),
      eq(intranetPublication.kind, 'announcement'),
      eq(intranetPublication.lifecycle, 'published'),
      eq(intranetPublication.moderationState, 'clear'),
      lte(intranetPublication.publishedAt, now),
      or(isNull(intranetPublication.expiresAt), gt(intranetPublication.expiresAt, now)),
      eq(intranetAnnouncement.commonArea, true),
      eq(intranetPublicationVersion.showsChildren, false),
      inArray(intranetSpace.kind, [...SCREEN_SPACE_KINDS]),
    ))
    .orderBy(desc(intranetPublication.publishedAt), desc(intranetPublication.id));
  if (candidates.length === 0) return { screen, items: [] };
  const members = await membersOf(ctx, row, principal.establishmentId, on);
  const shown: typeof candidates = [];
  for (const candidate of candidates) {
    if (candidate.publication.publishedVersionId === null) continue;
    const reach = await reachOf(ctx, { space: candidate.space, audienceVersionId: candidate.publication.audienceVersionId, on });
    if (reach.addressed.some(personId => members.has(personId))) shown.push(candidate);
  }
  const ordered = [...shown].sort((a, b) => Number(b.publication.priority === 'important') - Number(a.publication.priority === 'important')).slice(0, SCREEN_ITEMS);
  if (ordered.length === 0) return { screen, items: [] };
  const versionIds = ordered.map(item => item.publication.publishedVersionId!);
  const versions = await ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), inArray(intranetPublicationVersion.id, versionIds)));
  const variants = await variantsOf(ctx, versionIds);
  const items = ordered.flatMap(({ publication, issuer }): ScreenAnnouncement[] => {
    const version = versions.find(item => item.id === publication.publishedVersionId);
    if (!version) return [];
    const picked = pickVariant(variants.get(version.id) ?? [], { locale, authoritative: version.authoritativeLocale });
    return [{
      id: publication.id,
      title: picked?.variant.title ?? '',
      bodyHtml: withoutImages(picked?.variant.bodyHtml ?? ''),
      issuer: issuer ?? null,
      priority: publication.priority,
      publishedOn: Instant.inZone(publication.publishedAt!, TimeZone.utc).date,
      versionNumber: version.number,
      locale: picked?.variant.locale ?? version.authoritativeLocale,
    }];
  });
  return { screen, items };
});
