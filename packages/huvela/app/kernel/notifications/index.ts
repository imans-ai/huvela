/**
 * Client entry point of the `notifications` kernel module. Never imports `server/` (ADR 0010); the
 * wire types in `./wire` mirror the routes under `/api/huvela/ui/notifications/`.
 *
 * - Reads: `useMyNotifications(unreadOnly)`, `useOpenedNotification(id)` (opening marks it read),
 *   `useNotificationPreferences()`, `useNotificationSettings()` (each `{ channels, types }`).
 * - Changes: `useMarkAllRead()`, `useSetPreference()`, `useResetPreference()` (one type or a
 *   category back to the Organization's default), `useSetNotificationSetting()`.
 * - The preference pages' parts, shared by For me and Settings: `NotificationCategoryCard` (a
 *   collapsible Notification Category), `NotificationTypeRow`, `ChannelChips` (summary or toggle
 *   buttons) and `DeliveryPanel` (one type's channels in a form slideover).
 * - Pure helpers: `groupByCategory`, `deliverySummary`, `channelChips`, `toggleChannel`,
 *   `unavailableChannels`, `categoryIcon`, `mutedFor`, `mutedWhenEnabled`, `settingWhenEnabled`,
 *   `settingWithChannels`, `settingDefaults`, and the window form's `dayHoursOf`, `windowOf`,
 *   `validDayHours`.
 * - `ContactWindowSettings`: the Contact Window part of Settings › Notifications, with its own
 *   reads and changes (`/contact-window`) and the Establishment window form.
 *
 * The Host's bell is fed by the server (the module's activity source); every bell item opens the
 * Notification's own page.
 */
import { type MaybeRefOrGetter, computed, onMounted, shallowRef, toValue } from 'vue';
import { useI18n } from '#imports';
import { type HuvelaCommand, type HuvelaQuery, type Failure, describeFailure, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../screens';
import { formatParams } from './wire';
import { useTimeFormat } from '../time';
import type { Channel, NotificationList, NotificationPreferences, NotificationSettingsView, NotificationView, PreferenceView, TypeSettingView } from './wire';

export { default as ContactWindowSettings } from './ContactWindowSettings.vue';
export { default as ChannelChips } from './ChannelChips.vue';
export { default as DeliveryPanel } from './DeliveryPanel.vue';
export { default as NotificationCategoryCard } from './NotificationCategoryCard.vue';
export { default as NotificationTypeRow } from './NotificationTypeRow.vue';
export {
  CHANNELS, WEEK_DAYS, dayHoursOf, formatParams, mutedFor, mutedWhenEnabled, settingDefaults, settingWhenEnabled, settingWithChannels, validDayHours,
  windowOf,
} from './wire';
export type {
  Channel, ChannelOffer, ContactDecision, ContactWindowSettingsView, DayHours, DeliveryState, EstablishmentWindowSetting, EstablishmentWindowView,
  NotificationList, NotificationPreferences, NotificationSettingsView, NotificationView, PreferenceView, RequiredChannel, TypeSettingView, WindowSpan,
} from './wire';
export { CHANNEL_ICONS, categoryIcon, channelChips, deliverySummary, groupByCategory, sameChannels, toggleChannel, unavailableChannels } from './delivery';
export type { CategorisedType, CategoryGroup, ChannelChip } from './delivery';

const BASE = '/api/huvela/ui/notifications';

/** The current person's Notifications, newest first, with the unread count. */
export function useMyNotifications(unreadOnly: MaybeRefOrGetter<boolean>): HuvelaQuery<NotificationList> {
  return useHuvelaQuery<NotificationList>(BASE, {
    query: () => (toValue(unreadOnly) ? { unread: 'true' } : {}),
    isEmpty: list => list.items.length === 0,
  });
}

/**
 * One of the current person's Notifications, opened: the request marks it read. Shaped as a query
 * so `HuvelaRegion` renders its states (another person's is "not found").
 */
export function useOpenedNotification(id: MaybeRefOrGetter<string>): HuvelaQuery<NotificationView> {
  const fetcher = useScreensFetch();
  const { t } = useI18n();
  const data = shallowRef<NotificationView | undefined>(undefined);
  const failure = shallowRef<Failure | null>(null);
  async function refresh(): Promise<void> {
    failure.value = null;
    try {
      data.value = await fetcher(`${BASE}/${encodeURIComponent(toValue(id))}/open`, { method: 'POST', body: {} }) as NotificationView;
    }
    catch (error) {
      failure.value = describeFailure(error);
    }
  }
  onMounted(() => void refresh());
  const status = computed(() => failure.value?.state ?? (data.value ? 'ready' : 'loading'));
  const message = computed(() => (failure.value ? t(failure.value.i18nKey, { ...failure.value.params }) : undefined));
  return {
    get data() {
      return data.value;
    },
    get status() {
      return status.value;
    },
    get message() {
      return message.value;
    },
    refresh,
  };
}

/** Marks every Notification of the current person read. */
export function useMarkAllRead(): HuvelaCommand<{ ids?: null }, { unread: number }> {
  return useHuvelaCommand('POST', `${BASE}/read`);
}

/** The current person's preferences per type, with the channels this installation delivers. */
export function useNotificationPreferences(): HuvelaQuery<NotificationPreferences> {
  return useHuvelaQuery<NotificationPreferences>(`${BASE}/preferences`, { isEmpty: preferences => preferences.types.length === 0 });
}

/** Mutes channels of an optional type for the current person. */
export function useSetPreference(): HuvelaCommand<{ type: string; muted: Channel[] }, PreferenceView> {
  return useHuvelaCommand('POST', `${BASE}/preferences`);
}

/** Puts one type, or every type of a category, back to the Organization's default for the current person. */
export function useResetPreference(): HuvelaCommand<{ type: string } | { category: string }, PreferenceView[]> {
  return useHuvelaCommand('POST', `${BASE}/preferences/reset`);
}

/** Every type with the Organization's setting (Settings › Notifications), with the channels this installation delivers. */
export function useNotificationSettings(): HuvelaQuery<NotificationSettingsView> {
  return useHuvelaQuery<NotificationSettingsView>(`${BASE}/settings`, { isEmpty: settings => settings.types.length === 0 });
}

/** Sets whether a type is on and its channels; send the version last read. */
export function useSetNotificationSetting(): HuvelaCommand<{ type: string; enabled: boolean; channels: Channel[] }, TypeSettingView> {
  return useHuvelaCommand('POST', `${BASE}/settings`);
}

/** Translates a notification's title or body with its parameters formatted for the reader. */
export function useNotificationText(): (key: string, params: NotificationView['params']) => string {
  const { t } = useI18n();
  const format = useTimeFormat();
  return (key, params) => t(key, formatParams(params, { instant: value => format.instant(value), date: value => format.date(value) }));
}
