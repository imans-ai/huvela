/**
 * What the notifications routes answer, mirrored for the client (client code never imports server
 * types, ADR 0010), and the pure helpers the screens use. No Nuxt or Vue runtime import.
 */

export const CHANNELS = ['in_app', 'email'] as const;
export type Channel = (typeof CHANNELS)[number];

export type DeliveryState = 'pending' | 'delivered' | 'not_available' | 'refused_demo';

/** What the Contact Window said for a Notification's external channels. */
export type ContactDecision = 'open' | 'held' | 'withheld' | 'urgent' | 'relaxed';

export interface NotificationView {
  readonly id: string;
  /** `null` when withdrawn. */
  readonly type: string | null;
  readonly labelKey: string;
  readonly titleKey: string;
  readonly bodyKey: string | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly link: string | null;
  readonly occurredAt: string;
  readonly read: boolean;
  readonly mandatory: boolean;
  readonly withdrawn: boolean;
  readonly deliveries: readonly { readonly channel: Exclude<Channel, 'in_app'>; readonly state: DeliveryState }[];
  /** How many events a batched row stands for; 1 otherwise. */
  readonly count: number;
  /** `null` with no external channel. */
  readonly contact: { readonly decision: ContactDecision; readonly from: string | null } | null;
}

export interface NotificationList {
  readonly items: readonly NotificationView[];
  readonly unread: number;
}

/** A channel that cannot be turned off for a type, with the copy key of its reason. */
export interface RequiredChannel {
  readonly channel: Channel;
  readonly reasonKey: string;
}

/** A channel the screens offer, and whether this installation can deliver it. */
export interface ChannelOffer {
  readonly channel: Channel;
  readonly available: boolean;
}

export interface PreferenceView {
  readonly type: string;
  readonly labelKey: string;
  readonly categoryKey: string;
  readonly descriptionKey: string | null;
  readonly mandatory: boolean;
  /** The Organization's channels for the type, the person's default; none when it switched the type off. */
  readonly organizationChannels: readonly Channel[];
  /** The channels that reach the person. */
  readonly channels: readonly Channel[];
  readonly muted: readonly Channel[];
  readonly requiredChannels: readonly RequiredChannel[];
  readonly customised: boolean;
}

export interface NotificationPreferences {
  readonly channels: readonly ChannelOffer[];
  readonly types: readonly PreferenceView[];
}

export interface TypeSettingView {
  readonly type: string;
  readonly labelKey: string;
  readonly categoryKey: string;
  readonly descriptionKey: string | null;
  readonly mandatory: boolean;
  readonly sensitivity: 'normal' | 'sensitive';
  readonly sensitive: boolean;
  readonly defaultChannels: readonly Channel[];
  readonly enabled: boolean;
  readonly channels: readonly Channel[];
  readonly requiredChannels: readonly RequiredChannel[];
  readonly customised: boolean;
  readonly version: number;
}

export interface NotificationSettingsView {
  readonly channels: readonly ChannelOffer[];
  readonly types: readonly TypeSettingView[];
}

/** One span of a weekly working window: a day (1 Monday to 7 Sunday) from one time to a later one (`"08:00:00"`). */
export interface WindowSpan {
  readonly day: number;
  readonly from: string;
  readonly to: string;
}

export type EstablishmentWindowSetting = 'default' | 'window' | 'no_single_window';

export interface EstablishmentWindowView {
  readonly establishmentId: string;
  readonly name: string;
  readonly legalEntityName: string;
  readonly timeZone: string | null;
  readonly setting: EstablishmentWindowSetting;
  readonly window: readonly WindowSpan[] | null;
  readonly defaultWindow: readonly WindowSpan[];
  readonly relaxable: boolean;
  readonly version: number;
}

export interface ContactWindowSettingsView {
  readonly relaxed: boolean;
  readonly version: number;
  readonly establishments: readonly EstablishmentWindowView[];
}

/** The days of the week, Monday first, as the window spans number them. */
export const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** One row of the window form (form state, so not read-only): a day, whether it is worked, and its hours (`"08:00"`). */
export interface DayHours {
  day: number;
  worked: boolean;
  from: string;
  to: string;
}

/** Whether a value is one of the ways an Establishment's window is set. */
export const isWindowSetting = (value: unknown): value is EstablishmentWindowSetting => value === 'default' || value === 'window' || value === 'no_single_window';

const hhmm = (time: string): string => time.slice(0, 5);

/** The form's rows for a window (the first span of each day; a day without one is not worked). */
export function dayHoursOf(window: readonly WindowSpan[]): DayHours[] {
  return WEEK_DAYS.map((day) => {
    const span = window.find(item => item.day === day);
    return span ? { day, worked: true, from: hhmm(span.from), to: hhmm(span.to) } : { day, worked: false, from: '08:00', to: '18:00' };
  });
}

/** The window the form's rows describe: one span per worked day. */
export function windowOf(rows: readonly DayHours[]): WindowSpan[] {
  return rows.filter(row => row.worked).map(row => ({ day: row.day, from: `${row.from}:00`, to: `${row.to}:00` }));
}

/** Whether every worked day ends after it starts, and at least one day is worked. */
export function validDayHours(rows: readonly DayHours[]): boolean {
  const worked = rows.filter(row => row.worked);
  return worked.length > 0 && worked.every(row => /^\d{2}:\d{2}$/.test(row.from) && /^\d{2}:\d{2}$/.test(row.to) && row.from < row.to);
}

const ordered = (channels: Iterable<Channel>): Channel[] => {
  const set = new Set(channels);
  return CHANNELS.filter(channel => set.has(channel));
};

/** The setting after the Organization switches a type on or off. Switching on with no channel brings back the defaults. */
export function settingWhenEnabled(setting: TypeSettingView, enabled: boolean): { enabled: boolean; channels: Channel[] } {
  if (!enabled) return { enabled: false, channels: ordered(setting.channels) };
  return { enabled: true, channels: setting.channels.length > 0 ? ordered(setting.channels) : ordered(setting.defaultChannels) };
}

/** The setting after the Organization picks its channels for a type in the delivery panel: none switches it off. */
export function settingWithChannels(setting: TypeSettingView, channels: readonly Channel[]): { enabled: boolean; channels: Channel[] } {
  const picked = ordered(channels);
  return picked.length === 0 && !setting.mandatory ? { enabled: false, channels: ordered(setting.channels) } : { enabled: true, channels: picked };
}

/** The setting that puts a type back to its defaults in code. */
export const settingDefaults = (setting: TypeSettingView): { enabled: boolean; channels: Channel[] } => ({ enabled: true, channels: ordered(setting.defaultChannels) });

/** The muted channels when a person keeps only `channels` of what the Organization allows. */
export function mutedFor(preference: PreferenceView, channels: readonly Channel[]): Channel[] {
  return ordered(preference.organizationChannels.filter(channel => !channels.includes(channel)));
}

/** The muted channels after a person switches a type on (every channel of the Organization's) or off (none). */
export function mutedWhenEnabled(preference: PreferenceView, on: boolean): Channel[] {
  return on ? [] : ordered(preference.organizationChannels);
}

/** The formatters a notification's text needs, bound to the reader's locale and zone. */
export interface ParamFormats {
  readonly instant: (instant: string) => string;
  readonly date: (date: string) => string;
}

/**
 * A notification is emitted once and read later, in another locale and zone, so a moment travels in
 * its parameters as data: a name ending in `At` holds an instant (`"2026-11-14T13:05:00.000Z"`) and
 * one ending in `On` a local date. The reader sees each formatted for them; anything else is as sent.
 */
export function formatParams(params: Readonly<Record<string, string | number>>, formats: ParamFormats): Record<string, string | number> {
  return Object.fromEntries(Object.entries(params).map(([name, value]) => {
    if (typeof value !== 'string') return [name, value];
    try {
      if (/At$/.test(name)) return [name, formats.instant(value)];
      if (/On$/.test(name)) return [name, formats.date(value)];
    }
    catch {
      return [name, value];
    }
    return [name, value];
  }));
}
