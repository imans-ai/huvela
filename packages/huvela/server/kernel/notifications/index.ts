/**
 * Server entry point of the `notifications` kernel module: typed Notifications.
 *
 * The module's only public surface (ADR 0010). An area tells people that something happened and
 * never decides channels, preferences or who may still see it:
 *
 * - Declare a type in code with `defineNotificationType({ key, labelKey, titleKey, bodyKey?,
 *   categoryKey?, descriptionKey?, channels, mandatory, sensitivity, params?, capability?, link?,
 *   urgent?, batchKey? })` and
 *   register it from the area's composition file with `registerNotificationType(type)`. Parameters
 *   carry a Data Class each and never a sensitive one; copy is i18n keys, never sentences. Only a
 *   type declared `urgent: true` in code breaks the Contact Window (a copy made urgent at runtime is
 *   refused); a `batchKey` turns repeated events into one unread row with a count. A type is shown
 *   under its Notification Category (`categoryKey`, by default its module's
 *   `huvela.notifications.categories.<module>`) with its `descriptionKey` line.
 * - In a command: `emit(ctx, { type, recipients, subject, params, key? })`. Recipients are Persons
 *   (`{ personId }`, followed through the access link) or Host Users (`{ userId }`). One row per
 *   recipient in the caller's transaction; external channels go through the outbox after the
 *   commit.
 * - The current person: `myNotifications`, `openNotification` (marks it read), `markNotificationsRead`,
 *   `myNotificationPreferences` (`{ channels, types }`: each type with its category, description,
 *   the Organization's channels, the ones reaching the person, the Required channels with their
 *   reasons and whether it is customised), `setNotificationPreference` (optional types only),
 *   `resetPreference({ type } | { category })` (back to the Organization's default).
 * - The Organization: `notificationSettings` (`{ channels, types }`), `setNotificationSetting`
 *   (`huvela.notifications.manage`; saving the defaults makes a type read as not customised).
 * - The Contact Window (ADR 0145): `contactWindow(ctx, { personId, at })` → `{ open, nextOpensAt,
 *   source }`, from the Work Schedule (the working-window port, `registerWorkingWindowPort`), else
 *   the Establishment's setting, else the pack's default (`notifications.contactWindow`), the union
 *   over the person's relationships. Settings: `contactWindowSettings`, `setContactWindowRelaxed`
 *   (where the pack lets it), `setEstablishmentContactWindow` (a window, no single window, or the
 *   default). Every row with an external channel records the decision; it is shown, and enforced
 *   once an external channel exists.
 * - The channel port: `registerChannelAdapter(channel, adapter)`. No adapter exists yet (the Host
 *   has no mail seam), so e-mail is recorded as not available; a demo Organization never transmits.
 * - The Host's bell: `activitySource` (registered at boot), the single activity source of Huvela.
 *
 * Hidden: a row per recipient (or per batch key and recipient, counted once per emitter key); the
 * union of working windows and their fallbacks; resolving a Person to a Host User through the
 * access link; channel selection from defaults, the Organization's setting and personal mutes;
 * delivery states; access
 * checked again on every read, so a stale Notification reveals nothing. Reading a Notification
 * completes no work (that is the Inbox) and never satisfies a legal duty to deliver a document.
 */
export { CHANNELS, EXTERNAL_CHANNELS, channelsFor, organizationChannels } from './domain/channels';
export type { Channel, ExternalChannel, OrganizationSetting, PersonalPreference } from './domain/channels';
export {
  SENSITIVITIES, channelAdapter, contactWindowPort, defineNotificationType, notificationType, notificationTypes, registerChannelAdapter,
  registerNotificationType, registerWorkingWindowPort,
} from './ports';
export type {
  ChannelAdapter, ChannelMessage, ContactWindowPolicy, ContactWindowPort, NotificationLinkInput, NotificationType, NotificationTypeDefinition, Sensitivity,
  WorkingDay, WorkingWindowPort,
} from './ports';
export { CONTACT_DECISIONS, DELIVERY_STATES } from './schema';
export type { ContactDecision, DeliveryState, ParamValue } from './schema';
export {
  CONTACT_SOURCES, ESTABLISHMENT_WINDOW_SETTINGS, contactWindow, contactWindowSettings, setContactWindowRelaxed, setEstablishmentContactWindow,
} from './contact-window';
export type {
  ContactSource, ContactWindow, ContactWindowSettingsView, EstablishmentWindowSetting, EstablishmentWindowView, WeeklyWindow, WindowSource,
  WindowSpan,
} from './contact-window';
export { emit } from './emit';
export type { EmitInput, EmitResult, NotificationSubject, Recipient } from './emit';
export { WITHDRAWN, activityFeed, markNotificationsRead, myNotifications, openNotification } from './read';
export type { NotificationList, NotificationView } from './read';
export { myNotificationPreferences, notificationSettings, resetPreference, setNotificationPreference, setNotificationSetting } from './settings';
export type { ChannelOffer, NotificationPreferences, NotificationSettingsView, PreferenceView, RequiredChannel, TypeSettingView } from './settings';
export { CHANNEL_NOTICE_KEY, notificationRoute } from './delivery';
export { notificationEmitted } from './events';
export { breakGlassOpenedType, breakGlassReviewType, grantEndedType, grantGivenType } from './access-notices';
export { NOTIFICATIONS_PAGE, activitySource } from './activity';
export { registerNotifications } from './registration';
export * as notificationsInputs from './inputs';
