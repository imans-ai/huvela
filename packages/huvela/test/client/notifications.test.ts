/**
 * The pure part of the notifications screens: the preference pages' categories, delivery summaries
 * and channel chips, what a person's switch and panel mute, what the Organization's switch, panel
 * and reset save, and the Contact Window form's rows.
 */
import { describe, expect, it } from 'vitest';
import {
  NOT_OFFERED_HINT, UNAVAILABLE_HINT, categoryIcon, channelChips, deliverySummary, groupByCategory, toggleChannel, unavailableChannels,
} from '../../app/kernel/notifications/delivery';
import {
  type ChannelOffer, type PreferenceView, type TypeSettingView, dayHoursOf, formatParams, isWindowSetting, mutedFor, mutedWhenEnabled, settingDefaults,
  settingWhenEnabled, settingWithChannels, validDayHours, windowOf,
} from '../../app/kernel/notifications/wire';

const MANDATORY = 'huvela.notifications.required.mandatory';

const preference = (overrides: Partial<PreferenceView> = {}): PreferenceView => ({
  type: 'tasks.task_assigned', labelKey: 'x', categoryKey: 'huvela.notifications.categories.tasks', descriptionKey: null, mandatory: false,
  organizationChannels: ['in_app', 'email'], channels: ['in_app'], muted: ['email'], requiredChannels: [], customised: true, ...overrides,
});

const setting: TypeSettingView = {
  type: 'notifications.grant_given', labelKey: 'x', categoryKey: 'huvela.notifications.categories.access', descriptionKey: null, mandatory: false,
  sensitivity: 'normal', sensitive: false, defaultChannels: ['in_app'], enabled: true, channels: ['in_app', 'email'], requiredChannels: [], customised: true,
  version: 3,
};

const noEmail: ChannelOffer[] = [{ channel: 'in_app', available: true }, { channel: 'email', available: false }];
const both: ChannelOffer[] = [{ channel: 'in_app', available: true }, { channel: 'email', available: true }];

describe('the preference pages\' categories', () => {
  const mandatory = preference({ type: 'approvals.step_assigned', categoryKey: 'huvela.notifications.categories.approvals', mandatory: true, customised: false, requiredChannels: [{ channel: 'in_app', reasonKey: MANDATORY }] });
  const types = [
    preference({ type: 'tasks.task_assigned' }),
    mandatory,
    preference({ type: 'tasks.task_overdue', customised: false }),
    preference({ type: 'approvals.case_outcome', categoryKey: 'huvela.notifications.categories.approvals', customised: false }),
  ];

  it('groups types by category in the order the first of each comes, keeping the server\'s order inside', () => {
    expect(groupByCategory(types).map(group => [group.key, group.types.map(item => item.type)])).toEqual([
      ['huvela.notifications.categories.tasks', ['tasks.task_assigned', 'tasks.task_overdue']],
      ['huvela.notifications.categories.approvals', ['approvals.step_assigned', 'approvals.case_outcome']],
    ]);
  });

  it('marks a category locked when a type in it has a Required channel, and customised when one is customised', () => {
    const [tasks, approvals] = groupByCategory(types);
    expect(tasks).toMatchObject({ locked: false, customised: true });
    expect(approvals).toMatchObject({ locked: true, customised: false });
  });

  it('sorts categories by their names in the reader\'s locale when given them', () => {
    const names: Record<string, string> = { 'huvela.notifications.categories.tasks': 'Tarefas', 'huvela.notifications.categories.approvals': 'Aprovações' };
    expect(groupByCategory(types, key => names[key] ?? key).map(group => group.key)).toEqual(['huvela.notifications.categories.approvals', 'huvela.notifications.categories.tasks']);
    expect(groupByCategory([])).toEqual([]);
  });

  it('gives a known category its icon and any other a bell', () => {
    expect(categoryIcon('huvela.notifications.categories.tasks')).toBe('i-lucide-list-todo');
    expect(categoryIcon('huvela.time-off.categories.leave')).toBe('i-lucide-bell');
  });
});

describe('the delivery summary and the channel chips', () => {
  it('summarises the channels that reach the person, each with its lock and whether it can be delivered here', () => {
    expect(deliverySummary(preference({ channels: ['in_app', 'email'], requiredChannels: [{ channel: 'in_app', reasonKey: MANDATORY }] }), noEmail)).toEqual([
      { channel: 'in_app', selected: true, locked: true, unavailable: false, disabled: true, hintKey: MANDATORY },
      { channel: 'email', selected: true, locked: false, unavailable: true, disabled: true, hintKey: UNAVAILABLE_HINT },
    ]);
    expect(deliverySummary(preference({ channels: [] }), both)).toEqual([]);
  });

  it('presses and locks a Required channel with its reason, and disables one this installation cannot deliver or the Organization does not use', () => {
    const chips = channelChips({ offers: noEmail, selected: [], required: [{ channel: 'in_app', reasonKey: MANDATORY }] });
    expect(chips[0]).toMatchObject({ channel: 'in_app', selected: true, locked: true, disabled: true, hintKey: MANDATORY });
    expect(chips[1]).toMatchObject({ channel: 'email', selected: false, unavailable: true, disabled: true, hintKey: UNAVAILABLE_HINT });
    const personal = channelChips({ offers: both, selected: ['in_app'], required: [], allowed: ['in_app'] });
    expect(personal[1]).toMatchObject({ channel: 'email', disabled: true, hintKey: NOT_OFFERED_HINT });
    expect(personal[0]).toMatchObject({ channel: 'in_app', selected: true, disabled: false, hintKey: null });
  });

  it('toggles a free chip, and never a locked or disabled one', () => {
    const free = channelChips({ offers: both, selected: ['email'], required: [] });
    expect(toggleChannel(free, 'in_app')).toEqual(['in_app', 'email']);
    expect(toggleChannel(free, 'email')).toEqual([]);
    const locked = channelChips({ offers: both, selected: ['in_app', 'email'], required: [{ channel: 'in_app', reasonKey: MANDATORY }] });
    expect(toggleChannel(locked, 'in_app')).toEqual(['in_app', 'email']);
    expect(toggleChannel(locked, 'email')).toEqual(['in_app']);
  });

  it('names the channels this installation cannot deliver', () => {
    expect(unavailableChannels(noEmail)).toEqual(['email']);
    expect(unavailableChannels(both)).toEqual([]);
  });
});

describe('the notification preferences screen', () => {
  it('mutes what the person leaves out of the Organization\'s channels', () => {
    expect(mutedFor(preference(), ['in_app'])).toEqual(['email']);
    expect(mutedFor(preference(), ['email', 'in_app'])).toEqual([]);
    expect(mutedFor(preference(), [])).toEqual(['in_app', 'email']);
  });

  it('switches a type off by muting every channel of the Organization\'s, and on by muting none', () => {
    expect(mutedWhenEnabled(preference(), false)).toEqual(['in_app', 'email']);
    expect(mutedWhenEnabled(preference(), true)).toEqual([]);
  });
});

describe('the notification settings screen', () => {
  it('switches a type off keeping its channels, and back on with the defaults when it had none', () => {
    expect(settingWhenEnabled(setting, false)).toEqual({ enabled: false, channels: ['in_app', 'email'] });
    expect(settingWhenEnabled({ ...setting, enabled: false, channels: [] }, true)).toEqual({ enabled: true, channels: ['in_app'] });
  });

  it('saves the panel\'s channels, switching an optional type off when none is left', () => {
    expect(settingWithChannels(setting, ['email'])).toEqual({ enabled: true, channels: ['email'] });
    expect(settingWithChannels(setting, [])).toEqual({ enabled: false, channels: ['in_app', 'email'] });
    expect(settingWithChannels({ ...setting, mandatory: true }, [])).toEqual({ enabled: true, channels: [] });
  });

  it('resets a type to its defaults in code', () => {
    expect(settingDefaults({ ...setting, enabled: false })).toEqual({ enabled: true, channels: ['in_app'] });
  });
});

describe('notification parameters', () => {
  const formats = { instant: (value: string) => `instant(${value})`, date: (value: string) => `date(${value})` };

  it('formats moments for the reader and leaves the rest as sent', () => {
    expect(formatParams({ holder: 'Ana', endsAt: '2026-11-14T13:05:00.000Z', dueOn: '2026-11-20', count: 3 }, formats)).toEqual({
      holder: 'Ana', endsAt: 'instant(2026-11-14T13:05:00.000Z)', dueOn: 'date(2026-11-20)', count: 3,
    });
  });

  it('keeps a value the formatter cannot read', () => {
    const refuse = (): string => {
      throw new RangeError('no');
    };
    const strict = { instant: refuse, date: refuse };
    expect(formatParams({ endsAt: 'soon' }, strict)).toEqual({ endsAt: 'soon' });
  });
});

describe('the Contact Window form', () => {
  const window = [{ day: 1, from: '08:00:00', to: '18:00:00' }, { day: 6, from: '07:00:00', to: '11:00:00' }];

  it('shows one row per day, Monday first, worked where the window has a span', () => {
    const rows = dayHoursOf(window);
    expect(rows.map(row => row.day)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rows[0]).toEqual({ day: 1, worked: true, from: '08:00', to: '18:00' });
    expect(rows[1]).toMatchObject({ worked: false });
    expect(rows[5]).toEqual({ day: 6, worked: true, from: '07:00', to: '11:00' });
  });

  it('gives back the window of the worked days', () => {
    expect(windowOf(dayHoursOf(window))).toEqual(window);
  });

  it('wants one worked day at least, each ending after it starts', () => {
    expect(validDayHours(dayHoursOf(window))).toBe(true);
    expect(validDayHours(dayHoursOf([]))).toBe(false);
    expect(validDayHours([{ day: 1, worked: true, from: '18:00', to: '08:00' }])).toBe(false);
  });

  it('knows the three settings', () => {
    expect(['default', 'window', 'no_single_window', 'other'].filter(isWindowSetting)).toEqual(['default', 'window', 'no_single_window']);
  });
});
