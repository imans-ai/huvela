/**
 * The pure part of the two notification preference pages: types grouped into their Notification
 * Categories, the compact delivery summary of a row, and the channel chips of the delivery panel
 * with their locks and hints. No Nuxt or Vue runtime import; the server decides what is required
 * and what this installation delivers, and these helpers only draw it.
 */
import { CHANNELS, type Channel, type ChannelOffer, type RequiredChannel } from './wire';

/** What grouping needs from a type: its category, whether it is customised and its Required channels. */
export interface CategorisedType {
  readonly categoryKey: string;
  readonly customised: boolean;
  readonly requiredChannels: readonly RequiredChannel[];
}

/** One Notification Category with its types, in the order the server listed them. */
export interface CategoryGroup<T extends CategorisedType> {
  /** The category's copy key, also its identity. */
  readonly key: string;
  readonly types: readonly T[];
  /** Some type in it has a Required channel. */
  readonly locked: boolean;
  /** Some type in it is customised: the card reads Custom and offers Reset. */
  readonly customised: boolean;
}

/**
 * Groups types by category. Categories keep the order in which their first type comes, unless a
 * `label` is given, in which case they are sorted by it in the reader's locale; types keep the
 * server's order inside their category.
 */
export function groupByCategory<T extends CategorisedType>(types: readonly T[], label?: (categoryKey: string) => string): CategoryGroup<T>[] {
  const byKey = new Map<string, T[]>();
  for (const type of types) {
    const members = byKey.get(type.categoryKey);
    if (members) members.push(type);
    else byKey.set(type.categoryKey, [type]);
  }
  const groups = [...byKey.entries()].map(([key, members]) => ({
    key,
    types: members,
    locked: members.some(member => member.requiredChannels.length > 0),
    customised: members.some(member => member.customised),
  }));
  if (label) groups.sort((a, b) => label(a.key).localeCompare(label(b.key)));
  return groups;
}

/** One channel chip, in a row's summary or in the delivery panel. */
export interface ChannelChip {
  readonly channel: Channel;
  /** Whether the channel is chosen (pressed). */
  readonly selected: boolean;
  /** A Required channel: selected and cannot be turned off. */
  readonly locked: boolean;
  /** This installation cannot deliver it (no adapter). */
  readonly unavailable: boolean;
  /** Whether the chip cannot be toggled. */
  readonly disabled: boolean;
  /** Copy key of why it cannot be toggled (the Required channel's reason first); `null` when it can. */
  readonly hintKey: string | null;
}

export const UNAVAILABLE_HINT = 'huvela.notifications.delivery.unavailable_hint';
export const NOT_OFFERED_HINT = 'huvela.notifications.delivery.not_offered_hint';

const ordered = (channels: Iterable<Channel>): Channel[] => {
  const set = new Set(channels);
  return CHANNELS.filter(channel => set.has(channel));
};

/**
 * The chips of the delivery panel: one per channel the server offers. A Required channel is
 * selected and locked with its reason; a channel this installation cannot deliver is disabled
 * with a hint; with `allowed` (a person's page), a channel the Organization does not use for the
 * type is disabled too.
 */
export function channelChips(input: {
  readonly offers: readonly ChannelOffer[];
  readonly selected: readonly Channel[];
  readonly required: readonly RequiredChannel[];
  readonly allowed?: readonly Channel[];
}): ChannelChip[] {
  return input.offers.map(({ channel, available }) => {
    const required = input.required.find(item => item.channel === channel);
    const offered = input.allowed === undefined || input.allowed.includes(channel);
    const hintKey = required?.reasonKey ?? (!available ? UNAVAILABLE_HINT : !offered ? NOT_OFFERED_HINT : null);
    return {
      channel,
      selected: required !== undefined || input.selected.includes(channel),
      locked: required !== undefined,
      unavailable: !available,
      disabled: hintKey !== null,
      hintKey,
    };
  });
}

/**
 * A row's compact delivery summary: the channels that reach the recipient now, each with its lock
 * and whether this installation can deliver it. Empty when the type reaches nobody.
 */
export function deliverySummary(view: { readonly channels: readonly Channel[]; readonly requiredChannels: readonly RequiredChannel[] }, offers: readonly ChannelOffer[]): ChannelChip[] {
  return channelChips({ offers, selected: view.channels, required: view.requiredChannels }).filter(chip => chip.selected);
}

/** The selection after one chip is pressed; a locked or disabled chip changes nothing. */
export function toggleChannel(chips: readonly ChannelChip[], channel: Channel): Channel[] {
  const chip = chips.find(item => item.channel === channel);
  const selected = chips.filter(item => item.selected).map(item => item.channel);
  if (!chip || chip.disabled) return ordered(selected);
  return ordered(chip.selected ? selected.filter(item => item !== channel) : [...selected, channel]);
}

/** The channels the server offers that this installation cannot deliver, for the page's notice. */
export const unavailableChannels = (offers: readonly ChannelOffer[]): Channel[] => offers.filter(offer => !offer.available).map(offer => offer.channel);

/** Whether two selections hold the same channels. */
export const sameChannels = (a: readonly Channel[], b: readonly Channel[]): boolean => ordered(a).join(',') === ordered(b).join(',');

export const CHANNEL_ICONS: Readonly<Record<Channel, string>> = { in_app: 'i-lucide-bell', email: 'i-lucide-mail' };

const CATEGORY_ICONS: Readonly<Record<string, string>> = {
  'access': 'i-lucide-key-round',
  'agenda': 'i-lucide-calendar-clock',
  'approvals': 'i-lucide-stamp',
  'assets': 'i-lucide-package',
  'documents': 'i-lucide-file-text',
  'people': 'i-lucide-users',
  'tasks': 'i-lucide-list-todo',
  'time-off': 'i-lucide-plane',
};

/** The icon of a category card, from the last segment of its copy key; a bell for one not known here. */
export function categoryIcon(categoryKey: string): string {
  return CATEGORY_ICONS[categoryKey.slice(categoryKey.lastIndexOf('.') + 1)] ?? 'i-lucide-bell';
}
