/**
 * What the notifications module offers other code to plug into it.
 *
 * - **Notification types**, declared in code by the module that emits them
 *   (`defineNotificationType` in its own `ports.ts` or entry point) and registered from its
 *   composition file (`registerNotificationType`). A type says its copy keys, its default
 *   channels, whether it is mandatory, its sensitivity, the parameters it carries with their Data
 *   Classes, the Host Permission a recipient needs to see its subject, and where it links.
 * - **The channel port**: one adapter per external channel (`registerChannelAdapter`). No adapter
 *   exists: the Host offers no mail seam, so an e-mail
 *   delivery is recorded as not available and nothing fails.
 * - **The Contact Window's ports** (ADR 0145): the pack port `notifications.contactWindow` (the
 *   default working window, whether an Organization may relax the rule, whether an urgent type may
 *   break it), which packs implement in `server/packs/<pack>/notifications/`; and the
 *   working-window port `workingWindow(personId, day)` that the time-tracking area answers from the
 *   Work Schedule (`registerWorkingWindowPort`, from composition). Until it is registered no
 *   schedule is known and the window falls back to the Establishment's setting, then to the pack's
 *   default.
 *
 * A Notification is never proof of delivery of a document and completes no work: reading one only
 * marks it read. The Inbox is where work waits.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DataClass, isSensitiveDataClass } from '../../db/schema/columns';
import { definePort } from '../country';
import type { OperationContext } from '../http';
import type { Id, SubjectRef } from '../ids';
import type { Instant, LocalDate } from '../time';
import { CHANNELS, type Channel, type ExternalChannel } from './domain/channels';
import type { WeeklyWindow } from './domain/contact-window';

export type { WeeklyWindow, WindowSpan } from './domain/contact-window';

/**
 * How careful the type must be outside the list: a `sensitive` type (a health leave, a disciplinary
 * step) shows in the Host's bell under its name only, with no parameters; a `normal` one shows its
 * title with its parameters. External channels always carry a generic notice and a link.
 */
export const SENSITIVITIES = ['normal', 'sensitive'] as const;
export type Sensitivity = (typeof SENSITIVITIES)[number];

/** What a type's link is built from when the row is read. */
export interface NotificationLinkInput {
  readonly subject: SubjectRef;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface NotificationTypeDefinition<P extends string = string> {
  /** `<module>.<snake_case>`, unique: `approvals.step_assigned`. */
  readonly key: string;
  /** Copy key of the type's name, in the preferences and the Organization settings. */
  readonly labelKey: string;
  /** Copy key of one Notification's title, rendered with its parameters. */
  readonly titleKey: string;
  /** Copy key of its one-line description, rendered with its parameters. */
  readonly bodyKey?: string;
  /**
   * Copy key of the Notification Category it is shown under in the preferences and the
   * Organization settings; by default its module's (`huvela.notifications.categories.<module>`).
   */
  readonly categoryKey?: string;
  /** Copy key of a line that says, in the preferences and the settings, when the type is sent. */
  readonly descriptionKey?: string;
  /** The default channels; a mandatory type always includes `in_app`. */
  readonly channels: readonly Channel[];
  /** An approval step or Acceptance assigned to you, a legal deadline you own, break-glass: never muted. */
  readonly mandatory: boolean;
  readonly sensitivity: Sensitivity;
  /**
   * The parameters a Notification carries, each with the Data Class of its value (`null`: no
   * personal data, such as a date or a count). A sensitive class is refused: its values never go
   * into a Notification, as they never go into an audit event.
   */
  readonly params?: Readonly<Record<P, DataClass | null>>;
  /**
   * The Host Permission a recipient needs to see the subject; with a Person on the subject, the
   * subject must also be inside one of the recipient's populations for it. Checked again every
   * time the row is read, so a recipient who lost access sees a withdrawn notice instead.
   */
  readonly capability?: PermissionCode;
  /** The Huvela route the Notification opens, built from its subject and parameters. */
  readonly link?: (input: NotificationLinkInput) => string | null;
  /**
   * Declared in code, never at runtime: an emergency (the intranet's `intranet.safety_alert`,
   * safety's urgent accident-report item) whose external delivery breaks the Contact Window, unless
   * the recipient's Country Pack refuses it. "Mandatory" and "important" never break it. The
   * emitting area sends it under its own Permission and records the reason in its own command.
   */
  readonly urgent?: true;
  /**
   * Social activity that should not flood the list: events of the type with the same key for the
   * same recipient become one unread row with a count ("comments on my post", one row per
   * Publication). Built from the parameters; once the row is read, the next event starts a new one.
   */
  batchKey?(params: Readonly<Record<P, string | number>>): string;
}

/** A declared type: what `emit` and the registry take. Its category is always known. */
export type NotificationType<P extends string = string> = Readonly<NotificationTypeDefinition<P>> & { readonly declared: true; readonly categoryKey: string };

const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const COPY_KEY = /^huvela\.[a-z0-9_.-]+$/;

/** The category of a type that names none: its module's, the segment before the dot of its key. */
const moduleCategory = (key: string): string => `huvela.notifications.categories.${key.slice(0, key.indexOf('.'))}`;

/** The types `defineNotificationType` returned: a copy with `urgent` added at runtime is not one of them. */
const declaredTypes = new WeakSet<object>();

/**
 * Declares a Notification type. Refuses a key that is not `<module>.<snake_case>`, copy keys
 * outside `huvela.*`, no channel, a mandatory type without the app channel, and a parameter of a
 * sensitive Data Class.
 */
export function defineNotificationType<const P extends string>(definition: NotificationTypeDefinition<P>): NotificationType<P> {
  if (!KEY.test(definition.key)) throw new TypeError(`A notification type is named <module>.<snake_case>, not "${definition.key}"`);
  if (definition.urgent !== undefined && definition.urgent !== true) throw new TypeError(`Notification type ${definition.key}: urgent is declared as true or left out`);
  if (definition.batchKey !== undefined && typeof definition.batchKey !== 'function') throw new TypeError(`Notification type ${definition.key}: batchKey builds the key from the parameters`);
  for (const key of [definition.labelKey, definition.titleKey, definition.bodyKey, definition.categoryKey, definition.descriptionKey]) {
    if (key !== undefined && !COPY_KEY.test(key)) throw new TypeError(`Notification type ${definition.key}: "${key}" is not an huvela.* copy key`);
  }
  if (definition.channels.length === 0 || definition.channels.some(channel => !(CHANNELS as readonly string[]).includes(channel))) {
    throw new TypeError(`Notification type ${definition.key} needs known default channels`);
  }
  if (definition.mandatory && !definition.channels.includes('in_app')) throw new TypeError(`Mandatory notification type ${definition.key} always reaches the app`);
  for (const [name, dataClass] of Object.entries(definition.params ?? {}) as [string, DataClass | null][]) {
    if (dataClass !== null && isSensitiveDataClass(dataClass)) {
      throw new TypeError(`Notification type ${definition.key}: parameter ${name} is of the sensitive class ${dataClass}; its values never go into a notification`);
    }
  }
  const type = Object.freeze({
    ...definition,
    categoryKey: definition.categoryKey ?? moduleCategory(definition.key),
    channels: Object.freeze([...definition.channels]),
    declared: true as const,
  });
  declaredTypes.add(type);
  return type;
}

const types = new Map<string, NotificationType>();

/**
 * Registers a type so it can be emitted and appears in the preferences and the Organization
 * settings; called from the emitting module's composition file. Registering the same key again
 * replaces it (the composition root may run more than once). Returns the unregistration, for tests.
 */
export function registerNotificationType(type: NotificationType): () => void {
  if (type.declared !== true || !declaredTypes.has(type)) throw new TypeError('A notification type is declared with defineNotificationType');
  types.set(type.key, type);
  return () => {
    if (types.get(type.key) === type) types.delete(type.key);
  };
}

/** The registered type of a key, if any. */
export function notificationType(key: string): NotificationType | undefined {
  return types.get(key);
}

/** Every registered type, by key. */
export function notificationTypes(): NotificationType[] {
  return [...types.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ---------------------------------------------------------------------------------------------
// The channel port

/**
 * What an external channel is handed. Never the parameters: an e-mail carries a generic notice and
 * a link back into Huvela, where access is checked again.
 */
export interface ChannelMessage {
  readonly organizationId: string;
  readonly notificationId: Id;
  /** The Host User to reach (the one linked to the recipient Person, or the recipient user). */
  readonly userId: string;
  /** Copy key of the generic notice. */
  readonly noticeKey: string;
  /** The Huvela route of the Notification itself. */
  readonly link: string;
}

/** An adapter of one external channel, registered by a Host-specific composition. */
export interface ChannelAdapter {
  deliver(message: ChannelMessage): Promise<void>;
}

const adapters = new Map<ExternalChannel, ChannelAdapter>();

/** Registers the adapter of an external channel. Returns the unregistration, for tests. */
export function registerChannelAdapter(channel: ExternalChannel, adapter: ChannelAdapter): () => void {
  adapters.set(channel, adapter);
  return () => {
    if (adapters.get(channel) === adapter) adapters.delete(channel);
  };
}

/** The adapter of an external channel, or `undefined` while none is registered. */
export function channelAdapter(channel: ExternalChannel): ChannelAdapter | undefined {
  return adapters.get(channel);
}

// ---------------------------------------------------------------------------------------------
// The Contact Window's pack port

/** What a Country Pack says about contacting people outside their working time. */
export interface ContactWindowPolicy {
  /** The working window used when neither a Work Schedule nor an Establishment setting is known, in the relationship's zone. */
  readonly defaultWindow: WeeklyWindow;
  /** Whether an Organization may relax the rule (Portugal: no; Brazil and `generic`: yes). */
  readonly relaxable: boolean;
  /** Whether a type declared urgent may break the window. */
  readonly urgentMayBreak: boolean;
  /** Where the policy comes from, for the settings screen and the golden cases. */
  readonly source: string;
}

export interface ContactWindowPort {
  /** The policy on a date. */
  policy(on: LocalDate): ContactWindowPolicy;
}

/** `notifications.contactWindow`: not statutory, so the `generic` pack implements it too. */
export const contactWindowPort = definePort<ContactWindowPort>({
  name: 'notifications.contactWindow',
  statutory: false,
  labelKey: 'huvela.notifications.ports.contact_window',
});

// ---------------------------------------------------------------------------------------------
// The working-window port (answered by the time-tracking area)

/** One relationship's working time on a day, from its Work Schedule. */
export interface WorkingDay {
  readonly relationshipId: Id;
  /** The windows that start on the day, in instants; empty on a day off. */
  readonly windows: readonly { readonly from: Instant; readonly to: Instant }[];
}

/**
 * The working windows of a person's relationships on a local day (each in its own zone). A
 * relationship left out of the answer has no Work Schedule known for the day: its window falls back
 * to the Establishment's setting, then to the pack's default. The caller never learns more than
 * whether a moment is inside working time.
 */
export interface WorkingWindowPort {
  workingWindow(ctx: OperationContext, input: { readonly personId: Id; readonly day: LocalDate }): Promise<readonly WorkingDay[]>;
}

let workingWindows: WorkingWindowPort | null = null;

/** Registers the working-window adapter (the time-tracking area's, from composition). Returns the unregistration, for tests. */
export function registerWorkingWindowPort(port: WorkingWindowPort): () => void {
  workingWindows = port;
  return () => {
    if (workingWindows === port) workingWindows = null;
  };
}

/** The working-window adapter, or `null` while none is registered (no schedule is known). */
export function workingWindowPort(): WorkingWindowPort | null {
  return workingWindows;
}
