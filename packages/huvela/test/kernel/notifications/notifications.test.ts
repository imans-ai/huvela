/**
 * The notifications module through its entry point: emitting in the caller's transaction,
 * recipients and their links, channels from defaults, settings and preferences, access checked
 * again on read, external delivery with no adapter and on a demo Organization, read marks, the
 * Host's bell, the break-glass notice, the demo, and the routes.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { H3Event } from 'h3';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import { digestType } from '../../../server/kernel/agenda';
import { taskAssignedType } from '../../../server/kernel/tasks';
import { endGrant, listProfiles, grantAccess, openBreakGlass, unlinkPerson } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { demo as accessDemo } from '../../../server/kernel/access/demo';
import { type CommandContext, defineCommand } from '../../../server/kernel/http';
import { type Id, deterministicId } from '../../../server/kernel/ids';
import {
  type EmitInput, type NotificationType, WITHDRAWN, activitySource, defineNotificationType, emit, markNotificationsRead, myNotificationPreferences,
  myNotifications, notificationSettings, notificationTypes, openNotification, registerChannelAdapter, registerNotificationType, resetPreference, setNotificationPreference,
  setNotificationSetting,
} from '../../../server/kernel/notifications';
import { demo } from '../../../server/kernel/notifications/demo';
import { drainOutbox } from '../../../server/kernel/outbox';
import { ensureDefaults, markDemoOrganization, registerDefaults } from '../../../server/kernel/seeding';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import listRoute from '../../../server/api/huvela/ui/notifications/index.get';
import openRoute from '../../../server/api/huvela/ui/notifications/[id]/open.post';
import settingsRoute from '../../../server/api/huvela/ui/notifications/settings.get';
import setSettingRoute from '../../../server/api/huvela/ui/notifications/settings.post';
import preferencesRoute from '../../../server/api/huvela/ui/notifications/preferences.get';
import resetPreferenceRoute from '../../../server/api/huvela/ui/notifications/preferences/reset.post';
import {
  type TestContext, accessAdministrator, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, recordTestAuditEvent,
  testLegalEntities, testSubjectKind,
} from '../../support';

const thingHappened = defineNotificationType({
  key: 'notifications-test.thing_happened',
  labelKey: 'huvela.notifications-test.thing.label',
  titleKey: 'huvela.notifications-test.thing.title',
  bodyKey: 'huvela.notifications-test.thing.body',
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { name: 'directory', count: null },
  link: ({ subject }) => `/huvela/test/${subject.id}`,
});

const stepAssigned = defineNotificationType({
  key: 'notifications-test.step_assigned',
  labelKey: 'huvela.notifications-test.step.label',
  titleKey: 'huvela.notifications-test.step.title',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
});

const aboutSomeone = defineNotificationType({
  key: 'notifications-test.about_someone',
  labelKey: 'huvela.notifications-test.about.label',
  titleKey: 'huvela.notifications-test.about.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { name: 'directory' },
  capability: 'huvela.people.view',
  link: ({ subject }) => `/huvela/people/${subject.id}`,
});

const healthMatter = defineNotificationType({
  key: 'notifications-test.health_matter',
  labelKey: 'huvela.notifications-test.health.label',
  titleKey: 'huvela.notifications-test.health.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'sensitive',
  params: { name: 'directory' },
});

const OTHER_CATEGORY = 'huvela.notifications-test.categories.other';

const elsewhere = defineNotificationType({
  key: 'notifications-test.elsewhere',
  labelKey: 'huvela.notifications-test.elsewhere.label',
  titleKey: 'huvela.notifications-test.elsewhere.title',
  categoryKey: OTHER_CATEGORY,
  descriptionKey: 'huvela.notifications-test.elsewhere.description',
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
});

beforeAll(() => {
  for (const type of [thingHappened, stepAssigned, aboutSomeone, healthMatter, elsewhere]) registerNotificationType(type as NotificationType);
  registerDefaults('access', accessDefaults);
});

/** Runs `work` inside a command, as an area's command emits. */
const inCommand = defineCommand('notifications-test.act', async (ctx, work: (ctx: CommandContext) => Promise<unknown>) => {
  await recordTestAuditEvent(ctx);
  return work(ctx);
});

const subject = (key = 'subject') => ({ kind: testSubjectKind, id: deterministicId('notifications-test', key) });

async function send(t: TestContext, input: Omit<EmitInput, 'type'> & { type: NotificationType<string> }): Promise<readonly Id[]> {
  const result = await inCommand(t.ctx, ctx => emit(ctx, input as EmitInput)) as { ids: readonly Id[] };
  return result.ids;
}

const thing = (recipients: EmitInput['recipients'], extra: Partial<EmitInput> = {}) => ({
  type: thingHappened as NotificationType, recipients, subject: subject(), params: { name: 'Maria Souza', count: 3 }, ...extra,
});

async function user(t: TestContext, id: string, permissions: 'all' | readonly string[] = ['huvela.self.use']) {
  return t.asUser({ id, name: id }, { permissions: permissions as 'all' });
}

const START = LocalDate.parse('2024-01-02');

describe('emitting', () => {
  it('writes one row per recipient, which only that recipient sees, with its copy keys, parameters and link', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    const bruno = await user(t, 'bruno');
    const ids = await send(t, thing([{ userId: 'ana' }, { userId: 'ana' }]));
    expect(ids).toHaveLength(1);
    const { items, unread } = await myNotifications(ana.ctx, {});
    expect(unread).toBe(1);
    expect(items).toEqual([expect.objectContaining({
      id: ids[0],
      type: 'notifications-test.thing_happened',
      labelKey: 'huvela.notifications-test.thing.label',
      titleKey: 'huvela.notifications-test.thing.title',
      bodyKey: 'huvela.notifications-test.thing.body',
      params: { name: 'Maria Souza', count: 3 },
      link: `/huvela/test/${subject().id}`,
      read: false,
      mandatory: false,
      withdrawn: false,
    })]);
    expect((await myNotifications(bruno.ctx, {})).items).toEqual([]);
    const other = await t.otherOrganization({ user: { id: 'ana' } });
    expect((await myNotifications(other.ctx, {})).items).toEqual([]);
  });

  it('leaves nothing when the caller\'s transaction rolls back', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await expect(inCommand(t.ctx, async (ctx) => {
      await emit(ctx, thing([{ userId: 'ana' }]) as EmitInput);
      throw new Error('the area\'s command failed');
    })).rejects.toThrow('the area\'s command failed');
    expect(await myNotifications(ana.ctx, {})).toEqual({ items: [], unread: 0 });
  });

  it('refuses parameters the type does not declare, a missing one, and an unregistered type', async () => {
    const t = await createTestContext();
    await expect(send(t, thing([{ userId: 'ana' }], { params: { name: 'Maria', count: 1, salary: '9000.00' } })))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'notifications.unknown_param' } });
    await expect(send(t, thing([{ userId: 'ana' }], { params: { name: 'Maria' } })))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'notifications.param_value' } });
    const unregistered = defineNotificationType({ key: 'notifications-test.unregistered', labelKey: 'huvela.x.label', titleKey: 'huvela.x.title', channels: ['in_app'], mandatory: false, sensitivity: 'normal' });
    await expect(send(t, { type: unregistered as NotificationType, recipients: [{ userId: 'ana' }], subject: subject() })).rejects.toThrow(TypeError);
  });

  it('cannot declare a parameter of a sensitive Data Class, nor a mandatory type without the app', () => {
    expect(() => defineNotificationType({
      key: 'notifications-test.salary', labelKey: 'huvela.x.label', titleKey: 'huvela.x.title', channels: ['in_app'], mandatory: false, sensitivity: 'normal', params: { salary: 'compensation' },
    })).toThrow(/sensitive/);
    expect(() => defineNotificationType({ key: 'notifications-test.mail_only', labelKey: 'huvela.x.label', titleKey: 'huvela.x.title', channels: ['email'], mandatory: true, sensitivity: 'normal' })).toThrow(TypeError);
  });

  it('notifies nobody twice for the same key', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    expect(await send(t, thing([{ userId: 'ana' }], { key: 'event-1' }))).toHaveLength(1);
    expect(await send(t, thing([{ userId: 'ana' }], { key: 'event-1' }))).toHaveLength(0);
    expect((await myNotifications(ana.ctx, {})).items).toHaveLength(1);
  });

  it('reaches a Person through the user linked to them now, and leaves a user unlinked from them', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [paulista] = await testLegalEntities(t, 1);
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId: paulista!, start: START });
    const first = await user(t, 'maria-first');
    const link = await linkFor(t, first, maria.personId);
    await send(t, thing([{ personId: maria.personId }]));
    expect((await myNotifications(first.ctx, {})).items).toHaveLength(1);
    const admin = await accessAdministrator(t);
    await unlinkPerson(admin.ctx, { id: link.id, reason: 'Wrong account' });
    expect((await myNotifications(first.ctx, {})).items).toEqual([]);
    const second = await user(t, 'maria-second');
    await linkFor(t, second, maria.personId);
    expect((await myNotifications(second.ctx, {})).items).toHaveLength(1);
  });
});

describe('channels', () => {
  it('skip a recipient who muted an optional type, and keep the e-mail of one who muted only the app out of the list', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    const bruno = await user(t, 'bruno');
    await setNotificationPreference(ana.ctx, { type: thingHappened.key, muted: ['in_app', 'email'] });
    await setNotificationPreference(bruno.ctx, { type: thingHappened.key, muted: ['in_app'] });
    expect(await send(t, thing([{ userId: 'ana' }, { userId: 'bruno' }]))).toHaveLength(1);
    expect((await myNotifications(ana.ctx, {})).items).toEqual([]);
    expect((await myNotifications(bruno.ctx, {})).items).toEqual([]);
  });

  it('skip everyone when the Organization switched an optional type off', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const ana = await user(t, 'ana');
    await setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: false, channels: [] });
    expect(await send(t, thing([{ userId: 'ana' }]))).toEqual([]);
    expect((await myNotifications(ana.ctx, {})).items).toEqual([]);
  });

  it('never let a mandatory type be muted or switched off', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const ana = await user(t, 'ana');
    await expect(setNotificationPreference(ana.ctx, { type: stepAssigned.key, muted: ['in_app'] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.notifications.errors.mandatory_type' });
    await expect(setNotificationSetting(t.ctx, { type: stepAssigned.key, enabled: false, channels: ['in_app'] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.notifications.errors.mandatory_type' });
    await expect(setNotificationSetting(t.ctx, { type: stepAssigned.key, enabled: true, channels: ['email'] }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { issues: [{ path: ['channels'] }] } });
    await send(t, { type: stepAssigned as NotificationType, recipients: [{ userId: 'ana' }], subject: subject() });
    expect((await myNotifications(ana.ctx, {})).items).toEqual([expect.objectContaining({ type: stepAssigned.key, mandatory: true })]);
    const preferences = await myNotificationPreferences(ana.ctx, {});
    expect(preferences.types.find(item => item.type === stepAssigned.key)).toMatchObject({ mandatory: true, channels: ['in_app'], muted: [] });
  });
});

describe('external delivery', () => {
  it('records e-mail as not available when no adapter is registered, and nothing fails', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await send(t, thing([{ userId: 'ana' }]));
    expect((await myNotifications(ana.ctx, {})).items[0]!.deliveries).toEqual([{ channel: 'email', state: 'pending' }]);
    expect(await drainOutbox(t.ctx)).toMatchObject({ willRetry: 0, gaveUp: 0 });
    expect((await myNotifications(ana.ctx, {})).items[0]!.deliveries).toEqual([{ channel: 'email', state: 'not_available' }]);
  });

  it('hands an adapter a generic notice and a link, never the parameters', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    const sent: unknown[] = [];
    const unregister = registerChannelAdapter('email', { deliver: async message => void sent.push(message) });
    try {
      const [id] = await send(t, thing([{ userId: 'ana' }]));
      await drainOutbox(t.ctx);
      expect(sent).toEqual([{ organizationId: t.organization.id, notificationId: id, userId: 'ana', noticeKey: 'huvela.notifications.channel.notice', link: `/huvela/me/notifications/${id}` }]);
      expect((await myNotifications(ana.ctx, {})).items[0]!.deliveries).toEqual([{ channel: 'email', state: 'delivered' }]);
    }
    finally {
      unregister();
    }
  });

  it('refuses to transmit anything from a demo Organization', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await markDemoOrganization(t.ctx, { anchor: LocalDate.parse('2026-11-14'), groupName: 'Grupo Exemplo', storyVersion: 1 });
    const sent: unknown[] = [];
    const unregister = registerChannelAdapter('email', { deliver: async message => void sent.push(message) });
    try {
      await send(t, thing([{ userId: 'ana' }]));
      await drainOutbox(t.ctx);
      expect(sent).toEqual([]);
      expect((await myNotifications(ana.ctx, {})).items[0]!.deliveries).toEqual([{ channel: 'email', state: 'refused_demo' }]);
    }
    finally {
      unregister();
    }
  });
});

describe('access checked again on read', () => {
  async function arranged() {
    const t = await createTestContext({ permissions: 'all' });
    const [paulista] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Wesley Worker', legalEntityId: paulista!, start: START });
    const hr = await user(t, 'hr', ['huvela.self.use', 'huvela.people.view']);
    const grant = await grantFor(t, hr, { capabilities: ['huvela.people.view'] });
    const about = { kind: testSubjectKind, id: worker.personId, personId: worker.personId, relationshipId: worker.relationshipId, legalEntityId: paulista! };
    await send(t, { type: aboutSomeone as NotificationType, recipients: [{ userId: 'hr' }], subject: about, params: { name: 'Wesley Worker' } });
    return { t, hr, grant };
  }

  it('shows the subject while the recipient may still see it', async () => {
    const { hr } = await arranged();
    expect((await myNotifications(hr.ctx, {})).items[0]).toMatchObject({ withdrawn: false, params: { name: 'Wesley Worker' } });
  });

  it('shows a recipient who lost their Grant a withdrawn notice that reveals nothing', async () => {
    const { t, hr, grant } = await arranged();
    const admin = await accessAdministrator(t);
    await endGrant(admin.ctx, { id: grant.id, reason: 'Moved to another team' });
    const [item] = (await myNotifications(hr.ctx, {})).items;
    expect(item).toMatchObject({ withdrawn: true, type: null, ...WITHDRAWN, params: {}, link: null, read: false });
    expect(JSON.stringify(item)).not.toContain('Wesley');
    expect(await activitySource(() => hr.ctx).load({ event: {} as H3Event, database: {} as never, organizationId: t.organization.id, limit: 20 })).toEqual([]);
  });

  it('shows a recipient who lost the Host Permission a withdrawn notice', async () => {
    const { hr } = await arranged();
    hr.session.revoke('huvela.people.view');
    expect((await myNotifications(hr.ctx, {})).items[0]).toMatchObject({ withdrawn: true, params: {} });
  });
});

describe('reading', () => {
  it('opens one Notification and marks it read; another person\'s is not found', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    const bruno = await user(t, 'bruno');
    const [id] = await send(t, thing([{ userId: 'ana' }]));
    await expect(openNotification(bruno.ctx, { id: id! })).rejects.toMatchObject({ code: 'not_found' });
    expect(await openNotification(ana.ctx, { id: id! })).toMatchObject({ id, read: true, link: `/huvela/test/${subject().id}` });
    expect((await myNotifications(ana.ctx, {})).unread).toBe(0);
  });

  it('marks the ones named, or all, read; a name that is not the person\'s is not found', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await user(t, 'bruno');
    const [first] = await send(t, thing([{ userId: 'ana' }], { subject: subject('a') }));
    await send(t, thing([{ userId: 'ana' }], { subject: subject('b') }));
    const [bruno] = await send(t, thing([{ userId: 'bruno' }]));
    await expect(markNotificationsRead(ana.ctx, { ids: [first!, bruno!] })).rejects.toMatchObject({ code: 'not_found' });
    expect(await markNotificationsRead(ana.ctx, { ids: [first!] })).toEqual({ unread: 1 });
    expect(await markNotificationsRead(ana.ctx, {})).toEqual({ unread: 0 });
    expect((await myNotifications(ana.ctx, { unread: true })).items).toEqual([]);
  });

  it('needs a user: a job has no list', async () => {
    const t = await createTestContext({ machine: { id: 'key-1', label: 'Integration' } });
    await expect(myNotifications(t.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('the Host\'s bell', () => {
  it('lists the current user\'s unread Notifications, newest first, with stable ids, copy keys and at most the limit', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await user(t, 'bruno');
    const ids: Id[] = [];
    for (const [index, key] of ['a', 'b', 'c'].entries()) {
      ids.push(...await send(t, thing([{ userId: 'ana' }], { subject: subject(key), occurredAt: `2026-11-1${index}T09:00:00.000Z` as EmitInput['occurredAt'] })));
    }
    await send(t, thing([{ userId: 'bruno' }]));
    await send(t, { type: healthMatter as NotificationType, recipients: [{ userId: 'ana' }], subject: subject('h'), params: { name: 'Maria Souza' }, occurredAt: '2026-11-09T09:00:00.000Z' as EmitInput['occurredAt'] });
    await openNotification(ana.ctx, { id: ids[0]! });
    const source = activitySource(() => ana.ctx);
    expect(source.viewAllTo).toBe('/huvela/me/notifications');
    const load = (limit: number) => source.load({ event: {} as H3Event, database: {} as never, organizationId: t.organization.id, limit });
    expect(await load(1)).toEqual([{
      id: `huvela:notification:${ids[2]}`,
      titleKey: 'huvela.notifications-test.thing.title',
      descriptionKey: 'huvela.notifications-test.thing.body',
      params: { name: 'Maria Souza', count: 3 },
      at: '2026-11-12T09:00:00.000Z',
      to: `/huvela/me/notifications/${ids[2]}`,
    }]);
    const all = await load(20);
    expect(all.map(item => item.id)).toEqual([`huvela:notification:${ids[2]}`, `huvela:notification:${ids[1]}`, expect.stringMatching(/^huvela:notification:/)]);
    // A sensitive type shows under its name only, with no parameters.
    expect(all[2]).toEqual({ id: all[2]!.id, titleKey: 'huvela.notifications-test.health.label', at: '2026-11-09T09:00:00.000Z', to: `/huvela/me/notifications/${all[2]!.id.split(':')[2]}` });
    expect(await load(20)).toEqual(all);
  });
});

describe('settings and preferences', () => {
  it('lists every type for the Organization, and needs huvela.notifications.manage', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const settings = await notificationSettings(t.ctx, {});
    expect(settings.types.find(item => item.type === thingHappened.key)).toEqual({
      type: thingHappened.key, labelKey: thingHappened.labelKey, categoryKey: 'huvela.notifications.categories.notifications-test', descriptionKey: null,
      mandatory: false, sensitivity: 'normal', sensitive: false, defaultChannels: ['in_app', 'email'], enabled: true, channels: ['in_app', 'email'],
      requiredChannels: [], customised: false, version: 0,
    });
    expect(settings.types.map(item => item.type)).toEqual(expect.arrayContaining(['notifications.break_glass_review', 'notifications.grant_given']));
    const viewer = await user(t, 'viewer');
    await expect(notificationSettings(viewer.ctx, {})).rejects.toMatchObject({ code: 'no_permission' });
    await expect(setNotificationSetting(viewer.ctx, { type: thingHappened.key, enabled: false, channels: [] })).rejects.toMatchObject({ code: 'no_permission' });
  });

  it('audits a change of a type\'s setting, and refuses one made on a stale version or an unknown type', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const saved = await expectAuditEvent(t, {
      action: 'notifications.notification_setting.changed',
      changed: [
        { field: 'notification_setting.enabled', from: true, to: true },
        { field: 'notification_setting.channels', from: 'in_app,email', to: 'in_app' },
      ],
    }, () => setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: true, channels: ['in_app'] }, { expectedVersion: 0 }));
    expect(saved).toMatchObject({ channels: ['in_app'], customised: true, version: 1 });
    await expect(setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: false, channels: [] }, { expectedVersion: 0 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    expect(await setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: false, channels: [] }, { expectedVersion: 1 })).toMatchObject({ enabled: false, channels: [], version: 2 });
    await expect(setNotificationSetting(t.ctx, { type: 'nobody.knows', enabled: true, channels: ['in_app'] })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('audits a personal preference, and offers only the channels the Organization allows', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const ana = await user(t, 'ana');
    await expectAuditEvent(t, {
      action: 'notifications.notification_preference.changed',
      changed: [{ field: 'notification_preference.muted', from: '', to: 'email' }],
    }, () => setNotificationPreference(ana.ctx, { type: thingHappened.key, muted: ['email'] }));
    await setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: true, channels: ['in_app'] });
    expect((await myNotificationPreferences(ana.ctx, {})).types.find(item => item.type === thingHappened.key)).toEqual({
      type: thingHappened.key, labelKey: thingHappened.labelKey, categoryKey: 'huvela.notifications.categories.notifications-test', descriptionKey: null,
      mandatory: false, organizationChannels: ['in_app'], channels: ['in_app'], muted: [], requiredChannels: [], customised: false,
    });
  });
});

describe('categories, Required channels and reset', () => {
  it('has its name, its description and its category\'s name in every locale, for every type Huvela registers', async () => {
    await createTestContext();
    const locales = ['pt-br', 'en', 'es'].map((locale) => {
      const folder = fileURLToPath(new URL(`../../../i18n/locales/${locale}/`, import.meta.url));
      return { locale, files: readdirSync(folder).filter(name => name.endsWith('.json')).map(name => JSON.parse(readFileSync(`${folder}${name}`, 'utf8')) as unknown) };
    });
    const has = (files: readonly unknown[], key: string) => files.some(file => typeof key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), file) === 'string');
    // A module's default category is named in the notifications module's copy; a module without a
    // name there yet is shown under "Other" until it gets one.
    const named = new Set(['access', 'agenda', 'approvals', 'assets', 'documents', 'people', 'tasks', 'time-off'].map(module => `huvela.notifications.categories.${module}`));
    const missing: string[] = [];
    for (const type of notificationTypes().filter(item => !item.key.startsWith('notifications-test.'))) {
      const moduleDefault = `huvela.notifications.categories.${type.key.slice(0, type.key.indexOf('.'))}`;
      const keys = [type.labelKey, type.descriptionKey, type.categoryKey !== moduleDefault || named.has(moduleDefault) ? type.categoryKey : undefined];
      for (const { locale, files } of locales) {
        for (const key of keys) {
          if (key && !has(files, key)) missing.push(`${locale}: ${key}`);
        }
      }
    }
    for (const { locale, files } of locales) {
      for (const key of [...named, 'huvela.notifications.categories.other']) {
        if (!has(files, key)) missing.push(`${locale}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  const ofType = <T extends { type: string }>(items: readonly T[], key: string): T | undefined => items.find(item => item.type === key);

  it('puts a type under its module\'s category unless it names one, with its description, and refuses a category that is not a copy key', async () => {
    expect(thingHappened.categoryKey).toBe('huvela.notifications.categories.notifications-test');
    expect(elsewhere.categoryKey).toBe(OTHER_CATEGORY);
    expect(() => defineNotificationType({ ...elsewhere, key: 'notifications-test.bad', categoryKey: 'Other' })).toThrow(TypeError);
    expect(() => defineNotificationType({ ...elsewhere, key: 'notifications-test.bad', descriptionKey: 'when.it.happens' })).toThrow(TypeError);
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const settings = await notificationSettings(t.ctx, {});
    expect(ofType(settings.types, elsewhere.key)).toMatchObject({ categoryKey: OTHER_CATEGORY, descriptionKey: 'huvela.notifications-test.elsewhere.description' });
    expect(ofType(settings.types, healthMatter.key)).toMatchObject({ sensitive: true, sensitivity: 'sensitive' });
    expect(ofType(settings.types, 'notifications.grant_given')).toMatchObject({
      categoryKey: 'huvela.notifications.categories.access', descriptionKey: 'huvela.notifications.types.grant_given.description',
    });
    const preferences = await myNotificationPreferences(t.ctx, {});
    const testCategory = preferences.types.filter(item => item.categoryKey === thingHappened.categoryKey).map(item => item.type);
    expect(testCategory).toEqual(expect.arrayContaining([thingHappened.key, stepAssigned.key, aboutSomeone.key, healthMatter.key]));
    expect(testCategory).not.toContain(elsewhere.key);
  });

  it('says which channels this installation delivers: e-mail only once its adapter is registered', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    expect((await myNotificationPreferences(t.ctx, {})).channels).toEqual([{ channel: 'in_app', available: true }, { channel: 'email', available: false }]);
    const unregister = registerChannelAdapter('email', { deliver: async () => {} });
    try {
      expect((await notificationSettings(t.ctx, {})).channels).toEqual([{ channel: 'in_app', available: true }, { channel: 'email', available: true }]);
    }
    finally {
      unregister();
    }
  });

  it('locks every channel of a mandatory type for a person, and its app channel for the Organization, each with its reason', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    await setNotificationSetting(t.ctx, { type: stepAssigned.key, enabled: true, channels: ['in_app', 'email'] });
    const ana = await user(t, 'ana');
    expect(ofType((await myNotificationPreferences(ana.ctx, {})).types, stepAssigned.key)).toMatchObject({
      organizationChannels: ['in_app', 'email'],
      channels: ['in_app', 'email'],
      requiredChannels: [
        { channel: 'in_app', reasonKey: 'huvela.notifications.required.mandatory' },
        { channel: 'email', reasonKey: 'huvela.notifications.required.mandatory' },
      ],
      customised: false,
    });
    expect(ofType((await notificationSettings(t.ctx, {})).types, stepAssigned.key)).toMatchObject({
      requiredChannels: [{ channel: 'in_app', reasonKey: 'huvela.notifications.required.mandatory_in_app' }],
    });
    await expect(setNotificationPreference(ana.ctx, { type: stepAssigned.key, muted: ['email'] }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.notifications.errors.mandatory_type' });
    await expect(setNotificationSetting(t.ctx, { type: stepAssigned.key, enabled: true, channels: ['email'] }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ i18nKey: 'huvela.notifications.errors.mandatory_in_app' });
  });

  it('reads a type as customised while the person mutes one of the Organization\'s channels', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const ana = await user(t, 'ana');
    const saved = await setNotificationPreference(ana.ctx, { type: thingHappened.key, muted: ['email'] });
    expect(saved).toMatchObject({ organizationChannels: ['in_app', 'email'], channels: ['in_app'], muted: ['email'], customised: true });
    expect(ofType((await myNotificationPreferences(ana.ctx, {})).types, thingHappened.key)).toMatchObject({ customised: true });
    await setNotificationSetting(t.ctx, { type: thingHappened.key, enabled: true, channels: ['in_app'] });
    expect(ofType((await myNotificationPreferences(ana.ctx, {})).types, thingHappened.key)).toMatchObject({ channels: ['in_app'], muted: [], customised: false });
  });

  it('resets one type to the Organization\'s default, audited, and the type reads as the default again', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await setNotificationPreference(ana.ctx, { type: thingHappened.key, muted: ['in_app', 'email'] });
    await setNotificationPreference(ana.ctx, { type: elsewhere.key, muted: ['email'] });
    const reset = await expectAuditEvent(ana, {
      action: 'notifications.notification_preference.reset',
      changed: [{ field: 'notification_preference.muted', from: 'in_app,email', to: '' }],
    }, () => resetPreference(ana.ctx, { type: thingHappened.key }));
    expect(reset).toEqual([expect.objectContaining({ type: thingHappened.key, channels: ['in_app', 'email'], muted: [], customised: false })]);
    const types = (await myNotificationPreferences(ana.ctx, {})).types;
    expect(ofType(types, thingHappened.key)).toMatchObject({ customised: false });
    expect(ofType(types, elsewhere.key)).toMatchObject({ customised: true });
    expect(await send(t, thing([{ userId: 'ana' }]))).toHaveLength(1);
  });

  it('resets every type of a category at once and leaves other categories and other people alone', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    const bruno = await user(t, 'bruno');
    await setNotificationPreference(ana.ctx, { type: thingHappened.key, muted: ['email'] });
    await setNotificationPreference(ana.ctx, { type: healthMatter.key, muted: ['in_app'] });
    await setNotificationPreference(ana.ctx, { type: elsewhere.key, muted: ['email'] });
    await setNotificationPreference(bruno.ctx, { type: thingHappened.key, muted: ['email'] });
    const reset = await resetPreference(ana.ctx, { category: thingHappened.categoryKey });
    expect(reset.map(item => item.type)).toEqual(expect.arrayContaining([thingHappened.key, stepAssigned.key, aboutSomeone.key, healthMatter.key]));
    expect(reset.every(item => !item.customised)).toBe(true);
    const types = (await myNotificationPreferences(ana.ctx, {})).types;
    expect(types.filter(item => item.customised).map(item => item.type)).toEqual([elsewhere.key]);
    expect(ofType((await myNotificationPreferences(bruno.ctx, {})).types, thingHappened.key)).toMatchObject({ customised: true });
  });

  it('audits a reset that finds nothing changed, and refuses neither or both scopes and an unknown one', async () => {
    const t = await createTestContext();
    const ana = await user(t, 'ana');
    await expectAuditEvent(ana, { action: 'notifications.notification_preference.reset' }, () => resetPreference(ana.ctx, { category: OTHER_CATEGORY }));
    await expect(resetPreference(ana.ctx, {})).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.notifications.errors.reset_scope' });
    await expect(resetPreference(ana.ctx, { type: thingHappened.key, category: OTHER_CATEGORY })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(resetPreference(ana.ctx, { category: 'huvela.nobody.knows' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(resetPreference(ana.ctx, { type: 'nobody.knows' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('reads an Organization\'s type as customised while it differs from the defaults, and as the default once they are saved again', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const changed = await setNotificationSetting(t.ctx, { type: elsewhere.key, enabled: true, channels: ['in_app'] }, { expectedVersion: 0 });
    expect(changed).toMatchObject({ customised: true, version: 1 });
    const back = await setNotificationSetting(t.ctx, { type: elsewhere.key, enabled: true, channels: [...elsewhere.channels] }, { expectedVersion: 1 });
    expect(back).toMatchObject({ customised: false, channels: ['in_app', 'email'], version: 2 });
  });

  it('resets through the route', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    await setNotificationPreference(t.ctx, { type: elsewhere.key, muted: ['email'] });
    const reset = await t.request(resetPreferenceRoute, { method: 'POST', body: { category: OTHER_CATEGORY } });
    expect(reset).toMatchObject({ status: 200, body: [{ type: elsewhere.key, customised: false }] });
    const read = await t.request(preferencesRoute, {});
    expect(read).toMatchObject({ status: 200, body: { channels: [{ channel: 'in_app', available: true }, { channel: 'email', available: false }] } });
    expect(await t.request(resetPreferenceRoute, { method: 'POST', body: {} })).toMatchObject({ status: 400 });
  });
});

describe('break-glass', () => {
  it('tells the reviewers at once (mandatory) and the holder, never the holder as a reviewer', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await ensureDefaults(t.ctx);
    const admin = await accessAdministrator(t);
    const reviewer = await user(t, 'reviewer');
    const onCall = await user(t, 'on-call', ['huvela.self.use', 'huvela.access.break_glass']);
    await myNotifications(reviewer.ctx, {});
    const administrator = (await listProfiles(admin.ctx, {})).find(profile => profile.key === 'administrator')!;
    await grantAccess(admin.ctx, { userId: 'reviewer', profileId: administrator.id, justification: 'Whole group', reason: 'Head of people operations' });
    const glass = await openBreakGlass(onCall.ctx, { reason: 'Payroll incident INC-2231 at night' });
    await drainOutbox(t.ctx);
    await drainOutbox(t.ctx);

    const review = (await myNotifications(reviewer.ctx, {})).items.find(item => item.type === 'notifications.break_glass_review');
    expect(review).toMatchObject({ mandatory: true, params: { holder: 'on-call', endsAt: String(glass.endsAt) }, link: '/huvela/settings/access/break-glass', withdrawn: false });
    expect((await myNotifications(reviewer.ctx, {})).items.map(item => item.type)).toContain('notifications.grant_given');
    const mine = (await myNotifications(onCall.ctx, {})).items;
    expect(mine.map(item => item.type)).toEqual(['notifications.break_glass_opened']);
    expect(mine[0]).toMatchObject({ params: { endsAt: String(glass.endsAt) } });
    expect(Object.keys(mine[0]!.params)).not.toContain('hours');
    expect(glass.kind).toBe('break_glass');
  });
});

describe('the demo', () => {
  it('gives every persona Notifications, read and unread, among them the break-glass notice', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo: accessDemo }, { module: 'notifications', demo }] });
    await drainOutbox(t.ctx);
    await drainOutbox(t.ctx);
    const lists = new Map<string, Awaited<ReturnType<typeof myNotifications>>>();
    for (const key of ['administrator', 'hr_generalist', 'payroll_analyst', 'manager', 'employee']) {
      const persona = await t.asUser({ id: `demo-persona:${key}`, name: key }, { permissions: ['huvela.self.use'] });
      lists.set(key, await myNotifications(persona.ctx, {}));
      expect(lists.get(key)!.items.length, key).toBeGreaterThan(0);
    }
    const administrator = lists.get('administrator')!.items;
    expect(administrator.filter(item => item.type === 'notifications.break_glass_review').map(item => item.read).sort()).toEqual([false, true]);
    expect(lists.get('manager')!.items).toEqual([expect.objectContaining({ type: 'notifications.break_glass_opened', read: false })]);
    expect(lists.get('employee')!.items.map(item => item.type).sort()).toEqual(['notifications.grant_ended', 'notifications.grant_given']);
    const all = [...lists.values()].flatMap(list => list.items);
    expect(all.some(item => item.read)).toBe(true);
    expect(all.some(item => !item.read)).toBe(true);
  });

  it('shows a customised and a default person, an Organization\'s customised type and a type with Required channels', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'access', demo: accessDemo }, { module: 'notifications', demo }] });
    const employee = await t.asUser({ id: 'demo-persona:employee', name: 'employee' }, { permissions: ['huvela.self.use'] });
    const manager = await t.asUser({ id: 'demo-persona:manager', name: 'manager' }, { permissions: ['huvela.self.use'] });
    const customised = (types: readonly { type: string; customised: boolean }[]) => types.filter(item => item.customised).map(item => item.type);
    expect(customised((await myNotificationPreferences(employee.ctx, {})).types)).toEqual([taskAssignedType.key]);
    expect(customised((await myNotificationPreferences(manager.ctx, {})).types)).toEqual([]);
    expect(customised((await myNotificationPreferences(t.ctx, {})).types)).toEqual([taskAssignedType.key]);
    const settings = (await notificationSettings(t.ctx, {})).types;
    expect(settings.find(item => item.type === digestType.key)).toMatchObject({ customised: true, channels: ['in_app'] });
    expect(settings.find(item => item.type === 'notifications.break_glass_review')?.requiredChannels).toHaveLength(1);
  });
});

describe('routes', () => {
  it('opens through the route, and answers 404 for another person\'s Notification', async () => {
    const t = await createTestContext({ permissions: ['huvela.self.use'] });
    const [id] = await send(t, thing([{ userId: t.session.user.id }]));
    const opened = await t.request(openRoute, { method: 'POST', params: { id: id! } });
    expect(opened).toMatchObject({ status: 200, body: { id, read: true } });
    const other = await user(t, 'other');
    expect(await other.request(openRoute, { method: 'POST', params: { id: id! } })).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await t.request(listRoute, { query: { unread: 'false', limit: '10' } })).toMatchObject({ status: 200, body: { unread: 0, items: [{ id }] } });
  });

  it('saves a setting with If-Match', async () => {
    const t = await createTestContext({ permissions: ['huvela.notifications.manage'] });
    const saved = await t.request(setSettingRoute, { method: 'POST', body: { type: thingHappened.key, enabled: false, channels: [] }, headers: { 'if-match': '"0"' } });
    expect(saved).toMatchObject({ status: 200, body: { enabled: false, version: 1 } });
    const stale = await t.request(setSettingRoute, { method: 'POST', body: { type: thingHappened.key, enabled: true, channels: ['in_app'] }, headers: { 'if-match': '"0"' } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/notifications',
  route: listRoute,
  arrange: async (t) => {
    await send(t, thing([{ userId: t.session.user.id }]));
    return {};
  },
  anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: { items: [], unread: 0 } }),
});

describeAccessCases({
  name: 'POST /api/huvela/ui/notifications/[id]/open',
  route: openRoute,
  arrange: async (t) => {
    const [id] = await send(t, thing([{ userId: t.session.user.id }]));
    return { method: 'POST', params: { id: id! } };
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/notifications/settings',
  route: settingsRoute,
  arrange: async () => ({}),
  anotherOrganization: response => expect(response.status).toBe(200),
});
