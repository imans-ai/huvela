/**
 * Who gets what, on which channel: the Organization's setting per type (Settings › Notifications,
 * `huvela.notifications.manage`) and each person's preferences (For me). Both are audited. A
 * mandatory type cannot be switched off, lose the app channel or be muted.
 *
 * Both reads answer the types with their Notification Category and description, the channels
 * this installation can deliver (a channel with no adapter is offered but not available), and the
 * Required channels with their reasons, so the screens only draw. A person's type is customised
 * while they mute one of the channels the Organization lets it use; resetting removes their
 * preference, for one type or a whole category, and the Organization's default applies again. An
 * Organization's type is customised while its setting differs from the type's defaults in code.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { deterministicId, newId } from '../ids';
import { type Channel, CHANNELS, isExternalChannel, organizationChannels, refusePreference, refuseSetting } from './domain/channels';
import { settingOf } from './emit';
import { notFound, noPermission, refuse } from './errors';
import { notificationPreferenceKind, notificationSettingKind } from './kinds';
import { type NotificationType, type Sensitivity, channelAdapter, notificationType, notificationTypes } from './ports';
import { notificationPreference, notificationSetting } from './schema';

const MANAGE = 'huvela.notifications.manage';

/** A channel that cannot be turned off for the type, with the copy key of the reason shown beside its lock. */
export interface RequiredChannel {
  readonly channel: Channel;
  readonly reasonKey: string;
}

/** A channel the screens offer, and whether this installation can deliver it (an external one needs an adapter). */
export interface ChannelOffer {
  readonly channel: Channel;
  readonly available: boolean;
}

export interface TypeSettingView {
  readonly type: string;
  readonly labelKey: string;
  /** Copy key of its Notification Category. */
  readonly categoryKey: string;
  /** Copy key of the line that says when it is sent; `null` when the type declares none. */
  readonly descriptionKey: string | null;
  readonly mandatory: boolean;
  readonly sensitivity: Sensitivity;
  /** Shown in the Host's bell under its name only, with no parameters. */
  readonly sensitive: boolean;
  /** The type's channels in code. */
  readonly defaultChannels: readonly Channel[];
  readonly enabled: boolean;
  /** The channels the Organization lets it use now. */
  readonly channels: readonly Channel[];
  /** The channels the Organization cannot take away (the app channel of a mandatory type). */
  readonly requiredChannels: readonly RequiredChannel[];
  /** Whether the Organization's setting differs from the type's defaults in code. */
  readonly customised: boolean;
  /** 0 while the defaults apply; send it back to change the setting. */
  readonly version: number;
}

export interface NotificationSettingsView {
  readonly channels: readonly ChannelOffer[];
  readonly types: readonly TypeSettingView[];
}

export interface PreferenceView {
  readonly type: string;
  readonly labelKey: string;
  /** Copy key of its Notification Category. */
  readonly categoryKey: string;
  /** Copy key of the line that says when it is sent; `null` when the type declares none. */
  readonly descriptionKey: string | null;
  readonly mandatory: boolean;
  /** The channels the Organization lets the type use, the person's default; none when it switched the type off. */
  readonly organizationChannels: readonly Channel[];
  /** The channels that reach the person: the Organization's, less the ones they muted. */
  readonly channels: readonly Channel[];
  /** The channels of the Organization's that the person muted. */
  readonly muted: readonly Channel[];
  /** The channels the person cannot mute, with the reason: every channel of a mandatory type. */
  readonly requiredChannels: readonly RequiredChannel[];
  /** Whether the person changed the Organization's default (they mute one of its channels). */
  readonly customised: boolean;
}

export interface NotificationPreferences {
  readonly channels: readonly ChannelOffer[];
  readonly types: readonly PreferenceView[];
}

const ordered = (channels: readonly Channel[]): Channel[] => CHANNELS.filter(channel => channels.includes(channel));

const sameChannels = (a: readonly Channel[], b: readonly Channel[]): boolean => ordered(a).join(',') === ordered(b).join(',');

/** Every channel, and whether this installation delivers it: the app always, an external one once its adapter is registered. */
function channelOffers(): ChannelOffer[] {
  return CHANNELS.map(channel => ({ channel, available: !isExternalChannel(channel) || channelAdapter(channel) !== undefined }));
}

function requireType(key: string): NotificationType {
  const type = notificationType(key);
  if (!type) throw notFound('notification_type');
  return type;
}

function requireManage(ctx: OperationContext): void {
  if (!ctx.can(MANAGE)) throw noPermission(MANAGE);
}

function requireUser(ctx: OperationContext): string {
  const userId = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null;
  if (userId === null) throw noPermission('huvela.self.use');
  return userId;
}

type SettingRow = typeof notificationSetting.$inferSelect;
type PreferenceRow = typeof notificationPreference.$inferSelect;

async function settingRows(ctx: OperationContext): Promise<SettingRow[]> {
  return ctx.tx.select().from(notificationSetting).where(eq(notificationSetting.organizationId, ctx.organization.id));
}

async function preferenceRows(ctx: OperationContext, userId: string): Promise<PreferenceRow[]> {
  return ctx.tx.select().from(notificationPreference)
    .where(and(eq(notificationPreference.organizationId, ctx.organization.id), eq(notificationPreference.hostUserId, userId)));
}

function settingView(type: NotificationType, row: SettingRow | undefined): TypeSettingView {
  const enabled = type.mandatory || (row?.enabled ?? true);
  const channels = organizationChannels(type, row ?? null);
  return {
    type: type.key,
    labelKey: type.labelKey,
    categoryKey: type.categoryKey,
    descriptionKey: type.descriptionKey ?? null,
    mandatory: type.mandatory,
    sensitivity: type.sensitivity,
    sensitive: type.sensitivity === 'sensitive',
    defaultChannels: type.channels,
    enabled,
    channels,
    requiredChannels: type.mandatory ? [{ channel: 'in_app', reasonKey: 'huvela.notifications.required.mandatory_in_app' }] : [],
    customised: row !== undefined && (!enabled || !sameChannels(channels, organizationChannels(type, null))),
    version: row?.version ?? 0,
  };
}

function preferenceView(type: NotificationType, setting: Pick<SettingRow, 'enabled' | 'channels'> | null, row: Pick<PreferenceRow, 'muted'> | undefined): PreferenceView {
  const allowed = organizationChannels(type, setting);
  const muted = type.mandatory ? [] : ordered(row?.muted ?? []).filter(channel => allowed.includes(channel));
  return {
    type: type.key,
    labelKey: type.labelKey,
    categoryKey: type.categoryKey,
    descriptionKey: type.descriptionKey ?? null,
    mandatory: type.mandatory,
    organizationChannels: allowed,
    channels: allowed.filter(channel => !muted.includes(channel)),
    muted,
    requiredChannels: type.mandatory ? allowed.map(channel => ({ channel, reasonKey: 'huvela.notifications.required.mandatory' })) : [],
    customised: muted.length > 0,
  };
}

/** Every registered type with the Organization's setting for it, and the channels this installation delivers. */
export const notificationSettings = defineQuery('notifications.settings', async (ctx, _input: Record<string, never>): Promise<NotificationSettingsView> => {
  requireManage(ctx);
  const rows = await settingRows(ctx);
  return { channels: channelOffers(), types: notificationTypes().map(type => settingView(type, rows.find(row => row.type === type.key))) };
});

/**
 * Writes the Organization's setting for a type, against the version last read, and audits it.
 * Inside the module only: the command below, and the demo.
 */
export async function writeSetting(ctx: CommandContext, type: NotificationType, input: { enabled: boolean; channels: readonly Channel[] }): Promise<TypeSettingView> {
  const channels = ordered(input.channels);
  const refusal = refuseSetting(type, { enabled: input.enabled, channels: input.channels });
  if (refusal) throw refuse(refusal === 'mandatory_type' ? 'domain_rule_violated' : 'invalid_input', refusal, [refusal === 'mandatory_type' ? 'enabled' : 'channels']);
  const [current] = await ctx.tx.select().from(notificationSetting)
    .where(and(eq(notificationSetting.organizationId, ctx.organization.id), eq(notificationSetting.type, type.key)))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  const before = current ? { enabled: current.enabled, channels: current.channels } : null;
  const actor = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId;
  const now = ctx.clock.now();
  const id = current?.id ?? newId();
  if (current) {
    await ctx.tx.update(notificationSetting)
      .set({ enabled: input.enabled, channels, updatedBy: actor, updatedAt: now, version: sql`${notificationSetting.version} + 1` })
      .where(eq(notificationSetting.id, current.id));
  }
  else {
    await ctx.tx.insert(notificationSetting).values({ id, organizationId: ctx.organization.id, type: type.key, enabled: input.enabled, channels, updatedBy: actor, updatedAt: now });
  }
  await recordAuditEvent(ctx, {
    action: 'notifications.notification_setting.changed',
    subject: { kind: notificationSettingKind, id },
    changes: [{
      table: notificationSetting,
      id,
      fields: [
        { column: notificationSetting.enabled, from: before?.enabled ?? true, to: input.enabled },
        { column: notificationSetting.channels, from: organizationChannels(type, before).join(','), to: channels.join(',') },
      ],
    }],
  });
  const [row] = await ctx.tx.select().from(notificationSetting).where(eq(notificationSetting.id, id));
  return settingView(type, row);
}

/**
 * Sets whether a type is on and which channels it uses in the Organization. Send the version last
 * read (0 while the defaults apply). Refused for a mandatory type switched off or without the app.
 * Saving the type's defaults makes it read as not customised again.
 */
export const setNotificationSetting = defineCommand('notifications.setSetting', async (ctx, input: { type: string; enabled: boolean; channels: readonly Channel[] }): Promise<TypeSettingView> => {
  requireManage(ctx);
  return writeSetting(ctx, requireType(input.type), input);
});

/** The current person's preferences: every type, what the Organization lets it use, what they muted, and the channels this installation delivers. */
export const myNotificationPreferences = defineQuery('notifications.preferences', async (ctx, _input: Record<string, never>): Promise<NotificationPreferences> => {
  const userId = requireUser(ctx);
  const settings = await settingRows(ctx);
  const preferences = await preferenceRows(ctx, userId);
  return {
    channels: channelOffers(),
    types: notificationTypes().map(type => preferenceView(type, settings.find(row => row.type === type.key) ?? null, preferences.find(row => row.type === type.key))),
  };
});

/**
 * Writes one Host User's muted channels for a type and audits it. Inside the module only: the
 * current person's command, and the demo (which sets a persona's preference).
 */
export async function writePreference(ctx: CommandContext, userId: string, type: NotificationType, mutedInput: readonly Channel[]): Promise<PreferenceView> {
  const refusal = refusePreference(type, { muted: mutedInput });
  if (refusal) throw refuse(refusal === 'mandatory_type' ? 'domain_rule_violated' : 'invalid_input', refusal, ['muted']);
  const muted = ordered(mutedInput);
  const [current] = await ctx.tx.select().from(notificationPreference)
    .where(and(eq(notificationPreference.organizationId, ctx.organization.id), eq(notificationPreference.hostUserId, userId), eq(notificationPreference.type, type.key)))
    .for('update');
  const id = current?.id ?? newId();
  const now = ctx.clock.now();
  if (current) await ctx.tx.update(notificationPreference).set({ muted, updatedAt: now }).where(eq(notificationPreference.id, current.id));
  else await ctx.tx.insert(notificationPreference).values({ id, organizationId: ctx.organization.id, hostUserId: userId, type: type.key, muted, updatedAt: now });
  await recordAuditEvent(ctx, {
    action: 'notifications.notification_preference.changed',
    subject: { kind: notificationPreferenceKind, id },
    changes: [{ table: notificationPreference, id, fields: [{ column: notificationPreference.muted, from: ordered(current?.muted ?? []).join(','), to: muted.join(',') }] }],
  });
  return preferenceView(type, await settingOf(ctx, type.key), { muted });
}

/**
 * Mutes channels of an optional type for the current person (an empty list unmutes). Refused for
 * a mandatory type, whose every channel is required (`mandatory_type`).
 */
export const setNotificationPreference = defineCommand('notifications.setPreference', async (ctx, input: { type: string; muted: readonly Channel[] }): Promise<PreferenceView> => {
  const userId = requireUser(ctx);
  return writePreference(ctx, userId, requireType(input.type), input.muted);
});

/**
 * Resets the current person's preference to the Organization's default, for one type or for every
 * type of a Notification Category (exactly one of the two). Returns the types reset, as they read
 * now. A type they never changed is already at the default: resetting it changes nothing, and the
 * request is still audited.
 */
export const resetPreference = defineCommand('notifications.resetPreference', async (ctx, input: { type?: string | null; category?: string | null }): Promise<PreferenceView[]> => {
  const userId = requireUser(ctx);
  const type = input.type ?? null;
  const category = input.category ?? null;
  if ((type === null) === (category === null)) throw refuse('invalid_input', 'reset_scope', type === null ? ['type'] : ['category']);
  const types = type !== null ? [requireType(type)] : notificationTypes().filter(item => item.categoryKey === category);
  if (types.length === 0) throw notFound('notification_category');
  const keys = types.map(item => item.key);
  const rows = await ctx.tx.select().from(notificationPreference)
    .where(and(eq(notificationPreference.organizationId, ctx.organization.id), eq(notificationPreference.hostUserId, userId), inArray(notificationPreference.type, keys)))
    .for('update');
  for (const row of rows) {
    await ctx.tx.delete(notificationPreference).where(eq(notificationPreference.id, row.id));
    await recordAuditEvent(ctx, {
      action: 'notifications.notification_preference.reset',
      subject: { kind: notificationPreferenceKind, id: row.id },
      changes: [{ table: notificationPreference, id: row.id, fields: [{ column: notificationPreference.muted, from: ordered(row.muted).join(','), to: '' }] }],
    });
  }
  if (rows.length === 0) {
    const scope = type !== null ? `type:${type}` : `category:${category ?? ''}`;
    await recordAuditEvent(ctx, {
      action: 'notifications.notification_preference.reset',
      subject: { kind: notificationPreferenceKind, id: deterministicId('notifications.preference', `${ctx.organization.id}:${userId}:${scope}`) },
    });
  }
  const settings = await settingRows(ctx);
  return types.map(item => preferenceView(item, settings.find(row => row.type === item.key) ?? null, undefined));
});
