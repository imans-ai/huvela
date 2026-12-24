/**
 * Which channels carry a Notification to one recipient: the type's defaults in code, then the
 * Organization's setting for the type, then the recipient's own preference. Pure.
 *
 * - A mandatory type always reaches the app: the Organization may add or remove other channels,
 *   but cannot switch the type off or take the app away, and nobody can mute it.
 * - An optional type follows the Organization's setting (it may be switched off), and then loses
 *   the channels its recipient muted.
 */

/** The channels a Notification may go through. `in_app` is the list and the Host's bell. */
export const CHANNELS = ['in_app', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];

/** The channels that leave Huvela, delivered through the channel port after the commit. */
export const EXTERNAL_CHANNELS = ['email'] as const satisfies readonly Channel[];
export type ExternalChannel = (typeof EXTERNAL_CHANNELS)[number];

export const isExternalChannel = (channel: Channel): channel is ExternalChannel => (EXTERNAL_CHANNELS as readonly Channel[]).includes(channel);

/** What a type declares about its channels. */
export interface TypeChannels {
  readonly channels: readonly Channel[];
  readonly mandatory: boolean;
}

/** The Organization's setting for one type; absent while the defaults apply. */
export interface OrganizationSetting {
  readonly enabled: boolean;
  readonly channels: readonly Channel[];
}

/** One person's preference for one type; absent while they muted nothing. */
export interface PersonalPreference {
  readonly muted: readonly Channel[];
}

/** The refusals of a setting or a preference, named as the error copy names them. */
export type ChannelRefusal = 'mandatory_type' | 'mandatory_in_app' | 'no_channel' | 'unknown_channel';

const ordered = (channels: Iterable<Channel>): Channel[] => {
  const set = new Set(channels);
  return CHANNELS.filter(channel => set.has(channel));
};

/** The channels the Organization lets the type use: its setting, or the type's defaults. */
export function organizationChannels(type: TypeChannels, setting: OrganizationSetting | null): Channel[] {
  if (type.mandatory) return ordered(['in_app', ...(setting?.channels ?? type.channels)]);
  if (setting && !setting.enabled) return [];
  return ordered(setting?.channels ?? type.channels);
}

/** The channels that carry one Notification of the type to one recipient, in a fixed order. */
export function channelsFor(type: TypeChannels, setting: OrganizationSetting | null, preference: PersonalPreference | null): Channel[] {
  const allowed = organizationChannels(type, setting);
  if (type.mandatory || !preference) return allowed;
  return allowed.filter(channel => !preference.muted.includes(channel));
}

const unknown = (channels: readonly string[]) => channels.some(channel => !(CHANNELS as readonly string[]).includes(channel));

/** Why the Organization may not save this setting for the type, or `null` when it may. */
export function refuseSetting(type: TypeChannels, setting: OrganizationSetting): ChannelRefusal | null {
  if (unknown(setting.channels)) return 'unknown_channel';
  if (type.mandatory && !setting.enabled) return 'mandatory_type';
  if (type.mandatory && !setting.channels.includes('in_app')) return 'mandatory_in_app';
  if (setting.enabled && setting.channels.length === 0) return 'no_channel';
  return null;
}

/** Why a person may not mute these channels of the type, or `null` when they may. */
export function refusePreference(type: TypeChannels, preference: PersonalPreference): ChannelRefusal | null {
  if (unknown(preference.muted)) return 'unknown_channel';
  if (type.mandatory && preference.muted.length > 0) return 'mandatory_type';
  return null;
}
