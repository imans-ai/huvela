/**
 * Operation group `engine` of the `journeys` area through the area's entry point (ADR 0080, ADR
 * 0083): Journey Templates published and versioned, the resolver and the editor's preview, Journeys
 * opened idempotently on their trigger, a `proposed` Journey that sends nothing until released,
 * Journey Roles, Waivers, a moved Reference Date with its dry run, cancellation with reversal
 * Tasks, a registered Journey Action started and completed by `record` evidence, completion, typed
 * errors, audit events and version conflicts; the reads (board, my journeys, team journeys,
 * metrics, holdings); access cases as data; the Processing Registry; the shipped defaults.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addTask, applyDateChange, bindRole, board, cancelJourney, holdings, journey, journeysOf, metrics, myJourneys, openJourney, previewDateChange, publishTemplate,
  releaseJourney, reorderTemplates, resolve, retireTemplate, saveTemplateDraft, teamJourneys, template, templates, waiveItem,
} from '../../../server/areas/journeys';
import { defaults as journeysDefaults } from '../../../server/areas/journeys/defaults';
import { type JourneyActionDefinition, type JourneyActionStatus, registerHoldingsSource, registerJourneyAction } from '../../../server/areas/journeys/ports';
import { journeysTemplateVersion } from '../../../server/areas/journeys/schema';
import { privacyDeclarations } from '../../../server/composition';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { HuvelaError } from '../../../server/kernel/errors';
import { type Id, newId } from '../../../server/kernel/ids';
import { drainOutbox } from '../../../server/kernel/outbox';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { completeTask, pendingTasks } from '../../../server/kernel/tasks';
import { LocalDate } from '../../../server/kernel/time';
import boardRoute from '../../../server/api/huvela/ui/journeys/board.get';
import holdingsRoute from '../../../server/api/huvela/ui/journeys/holdings.get';
import journeyRoute from '../../../server/api/huvela/ui/journeys/[id].get';
import mineRoute from '../../../server/api/huvela/ui/journeys/mine.get';
import ofRoute from '../../../server/api/huvela/ui/journeys/of.get';
import resolveRoute from '../../../server/api/huvela/ui/journeys/resolve.get';
import teamRoute from '../../../server/api/huvela/ui/journeys/team.get';
import {
  type TestContext, accessAdministrator, auditEventsOf, createTestContext, describeAccessCases, expectImmutable, grantFor, linkFor, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const START = day('2020-01-02');
/** The newcomer's first day: nine days after the test's today (2026-11-14). */
const FIRST_DAY = day('2026-11-23');
const FORKLIFT = newId();
const OFFICE = newId();
const HR = ['huvela.journeys.view', 'huvela.journeys.manage', 'huvela.journeys.configure', 'huvela.journeys.waive', 'huvela.tasks.use'] as const;
const ACTION = 'journeys.test_welcome_kit';

registerDefaults('access', accessDefaults);
if (journeysDefaults) registerDefaults('journeys', journeysDefaults);

const perTest: (() => void)[] = [];
afterEach(() => {
  while (perTest.length > 0) perTest.pop()!();
});

/** A fictional Journey Action whose records the test moves by hand. */
function testAction(): { readonly records: Map<string, JourneyActionStatus>; readonly reversed: string[] } {
  const records = new Map<string, JourneyActionStatus>();
  const reversed: string[] = [];
  const action: JourneyActionDefinition = {
    key: ACTION,
    owner: 'journeys',
    statutory: false,
    params: { size: 'text' },
    async start(_ctx, input) {
      const ref = `${input.journeyId}:${input.itemKey}`;
      records.set(ref, 'open');
      return ref;
    },
    async status(_ctx, ref) {
      return records.get(ref) ?? 'cancelled';
    },
    async reverse(_ctx, ref) {
      reversed.push(ref);
      return records.get(ref) === 'done' ? 'needs_human' : 'reversed';
    },
  };
  perTest.push(registerJourneyAction(action));
  return { records, reversed };
}

interface World {
  readonly t: TestContext;
  readonly le: Id;
  readonly other: Id;
  readonly manager: { relationshipId: Id; personId: Id };
  readonly newcomer: { relationshipId: Id; personId: Id };
  readonly office: { relationshipId: Id; personId: Id };
  readonly buddy: { relationshipId: Id; personId: Id };
  readonly managerUser: TestContext;
  readonly newcomerUser: TestContext;
  readonly officeUser: TestContext;
  readonly action: ReturnType<typeof testAction>;
}

async function userFor(t: TestContext, id: string, personId: Id, permissions: readonly `${string}.${string}.${string}`[]): Promise<TestContext> {
  const user = await t.asUser({ id, name: id }, { permissions });
  await linkFor(t, user, personId);
  return user;
}

/**
 * HR (a Grant over everyone and the HR generalist profile, so it owns the fallback Tasks), a
 * manager, a forklift newcomer who starts in nine days (a pre-hire) and an office worker who
 * started this month.
 */
async function world(): Promise<World> {
  const action = testAction();
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: [...HR] });
  const admin = await accessAdministrator(t);
  const hrProfile = (await listProfiles(admin.ctx, {})).find(item => item.key === 'hr_generalist')!;
  await grantAccess(admin.ctx, { userId: t.session.user.id, profileId: hrProfile.id, legalEntityIds: null, justification: 'Test Grant across Legal Entities', reason: 'Test' });
  const [le, other] = await testLegalEntities(t, 2);
  const manager = t.people.addRelationship({ name: 'Marta Gestora', legalEntityId: le!, start: START });
  const newcomer = t.people.addRelationship({ name: 'Nilo Novato', legalEntityId: le!, start: FIRST_DAY, managerId: manager.relationshipId, jobId: FORKLIFT });
  const office = t.people.addRelationship({ name: 'Olga Escritório', legalEntityId: le!, start: day('2026-11-02'), managerId: manager.relationshipId, jobId: OFFICE });
  const buddy = t.people.addRelationship({ name: 'Beto Padrinho', legalEntityId: le!, start: START });
  const managerUser = await userFor(t, 'manager', manager.personId, ['huvela.tasks.use', 'huvela.team.use', 'huvela.self.use', 'huvela.journeys.waive']);
  const newcomerUser = await userFor(t, 'newcomer', newcomer.personId, ['huvela.tasks.use', 'huvela.self.use']);
  const officeUser = await userFor(t, 'office', office.personId, ['huvela.tasks.use', 'huvela.self.use']);
  return { t, le: le!, other: other!, manager, newcomer, office, buddy, managerUser, newcomerUser, officeUser, action };
}

const plant = (le: Id) => ({
  kind: 'onboarding' as const,
  name: 'Integração da fábrica',
  selection: [{ kind: 'legal_entity' as const, values: [le] }],
  definition: {
    phases: [{ key: 'before_start', title: 'Antes do início' }, { key: 'first_week', title: 'Primeira semana' }],
    items: [
      {
        key: 'prepare', title: 'Preparar o posto', phase: 'before_start', class: 'operational' as const, required: true, owner: { kind: 'line_manager' as const, level: 1 },
        due: { kind: 'reference' as const, reference: 'start_date', offset: 2, unit: 'calendar' as const, direction: 'before' as const }, dependsOn: [], conditions: [], completion: { kind: 'confirmation' as const },
      },
      {
        key: 'welcome_kit', title: 'Kit de boas-vindas', phase: 'before_start', class: 'operational' as const, required: true, owner: { kind: 'line_manager' as const, level: 1 },
        due: { kind: 'reference' as const, reference: 'start_date', offset: 1, unit: 'calendar' as const, direction: 'before' as const }, dependsOn: [], conditions: [],
        completion: { kind: 'action' as const, action: ACTION, params: { size: 'M' } },
      },
      {
        key: 'forklift_licence', title: 'Conferir a habilitação', phase: 'first_week', class: 'operational' as const, required: true, owner: { kind: 'line_manager' as const, level: 1 },
        due: { kind: 'reference' as const, reference: 'start_date', offset: 3, unit: 'calendar' as const, direction: 'after' as const }, dependsOn: [], conditions: [{ kind: 'job' as const, values: [FORKLIFT] }],
        completion: { kind: 'confirmation' as const },
      },
      {
        key: 'buddy_meeting', title: 'Conversa com o padrinho', phase: 'first_week', class: 'operational' as const, required: true, owner: { kind: 'role' as const, role: 'buddy' },
        due: { kind: 'reference' as const, reference: 'start_date', offset: 2, unit: 'calendar' as const, direction: 'after' as const }, dependsOn: [], conditions: [], completion: { kind: 'confirmation' as const },
      },
    ],
  },
});

/** The plant's template, published. */
async function publishPlant(w: World) {
  const draft = await saveTemplateDraft(w.t.ctx, plant(w.le));
  return publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
}

let triggers = 0;
async function open(w: World, options: { relationshipId?: Id; proposed?: boolean; ref?: string; roles?: Record<string, Id> } = {}) {
  triggers += 1;
  return openJourney(w.t.ctx, {
    kind: 'onboarding',
    relationshipId: options.relationshipId ?? w.newcomer.relationshipId,
    trigger: { kind: 'manual', ref: options.ref ?? `test-${triggers}` },
    referenceDates: { start_date: FIRST_DAY },
    ...(options.proposed ? { proposed: true } : {}),
    ...(options.roles ? { roles: options.roles } : {}),
  });
}

async function refusal(promise: Promise<unknown>): Promise<HuvelaError> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(HuvelaError);
  return error as HuvelaError;
}

const ruleOf = (error: HuvelaError) => (error.toJSON().details as { rule?: string } | undefined)?.rule;
const auditActions = async (t: TestContext) => (await auditEventsOf(t)).map(event => event.action);
const eventsOf = async (t: TestContext, type: string) => t.db.select().from(outboxEvent).where(and(eq(outboxEvent.organizationId, t.organization.id), eq(outboxEvent.type, type)));
const itemOf = async (w: World, journeyId: Id, key: string) => (await journey(w.t.ctx, { id: journeyId })).items.find(item => item.key === key)!;

const CONFIRMED = { kind: 'confirmation', confirmed: true } as const;

/** The manager completes an item's Task: a Journey Action's by its linked record, any other by confirmation. */
async function completeAsManager(w: World, journeyId: Id, key: string) {
  const item = await itemOf(w, journeyId, key);
  const pending = (await pendingTasks(w.managerUser.ctx, {})).find(entry => entry.taskId === item.taskId)!;
  await completeTask(w.managerUser.ctx, { taskId: item.taskId, ...(item.actionKey ? {} : { evidence: CONFIRMED }) }, { expectedVersion: pending.version });
}

describe('Journey Templates', () => {
  it('ships a published catch-all template of each kind', async () => {
    const w = await world();
    const all = await templates(w.t.ctx, {});
    for (const kind of ['hiring', 'onboarding', 'offboarding', 'move', 'return'] as const) {
      expect(all.filter(item => item.kind === kind && item.catchAll && item.state === 'published')).toHaveLength(1);
    }
  });

  it('publishes a draft as an immutable version and a second draft as the next version', async () => {
    const w = await world();
    const first = await publishPlant(w);
    expect(first).toMatchObject({ state: 'published', publishedNumber: 1, hasDraft: false, draft: null });
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.template.created', 'journeys.template.published']));
    const again = await saveTemplateDraft(w.t.ctx, { ...plant(w.le), templateId: first.id, name: 'Integração da fábrica (2026)' }, { expectedVersion: first.version });
    expect(again).toMatchObject({ hasDraft: true, publishedNumber: 1 });
    const second = await publishTemplate(w.t.ctx, { templateId: first.id }, { expectedVersion: again.version });
    expect(second.publishedNumber).toBe(2);
    expect((await template(w.t.ctx, { id: first.id })).versions.map(version => version.number)).toEqual([2, 1]);
    await expectImmutable(w.t, journeysTemplateVersion);
  });

  it('refuses a draft that breaks a rule with every problem, and a stale version', async () => {
    const w = await world();
    const bad = plant(w.le);
    const draft = await saveTemplateDraft(w.t.ctx, {
      ...bad,
      definition: { ...bad.definition, items: bad.definition.items.map(item => (item.key === 'prepare' ? { ...item, phase: 'nowhere', completion: { kind: 'action' as const, action: 'payroll.nothing_like_this', params: {} } } : item)) },
    });
    const error = await refusal(publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version }));
    expect(error.code).toBe('invalid_input');
    const codes = (error.toJSON().details as { issues: { code: string }[] }).issues.map(issue => issue.code);
    expect(codes).toEqual(expect.arrayContaining(['item_phase', 'action_unknown']));
    expect((await refusal(saveTemplateDraft(w.t.ctx, { ...plant(w.le), templateId: draft.id }, { expectedVersion: draft.version + 5 }))).code).toBe('version_conflict');
  });

  it('retires a template and orders the templates of a kind, the catch-all tried last', async () => {
    const w = await world();
    const plantTemplate = await publishPlant(w);
    const second = await publishTemplate(w.t.ctx, { templateId: (await saveTemplateDraft(w.t.ctx, { ...plant(w.other), name: 'Outra' })).id });
    const onboarding = (await templates(w.t.ctx, { kind: 'onboarding' })).filter(item => item.state !== 'retired');
    const catchAll = onboarding.find(item => item.catchAll)!;
    const ordered = await reorderTemplates(w.t.ctx, { kind: 'onboarding', templateIds: [catchAll.id, second.id, plantTemplate.id] });
    expect(ordered.map(item => item.id)).toEqual([second.id, plantTemplate.id, catchAll.id]);
    expect(ruleOf(await refusal(reorderTemplates(w.t.ctx, { kind: 'onboarding', templateIds: [second.id] })))).toBe('order_incomplete');
    const retired = await retireTemplate(w.t.ctx, { templateId: second.id, reason: 'Unidade fechada' }, { expectedVersion: ordered[0]!.version });
    expect(retired.state).toBe('retired');
  });
});

describe('resolve', () => {
  it('selects the first matching template and composes its items with an explanation each', async () => {
    const w = await world();
    const published = await publishPlant(w);
    const forklift = await resolve(w.t.ctx, { kind: 'onboarding', relationshipId: w.newcomer.relationshipId, date: FIRST_DAY });
    expect(forklift.template).toMatchObject({ templateId: published.id, number: 1 });
    expect(forklift.explanations.templates[0]).toMatchObject({ templateId: published.id, outcome: 'selected' });
    expect(forklift.items.map(item => item.key)).toEqual(['prepare', 'welcome_kit', 'forklift_licence', 'buddy_meeting']);
    const office = await resolve(w.t.ctx, { kind: 'onboarding', relationshipId: w.office.relationshipId, date: FIRST_DAY });
    expect(office.items.map(item => item.key)).not.toContain('forklift_licence');
    expect(office.explanations.items.find(item => item.key === 'forklift_licence')).toMatchObject({ outcome: 'excluded', reasons: ['template', 'condition_failed'], predicates: ['job'] });
  });

  it('falls back to the catch-all for a relationship the template does not select', async () => {
    const w = await world();
    await publishPlant(w);
    const elsewhere = w.t.people.addRelationship({ name: 'Elisa Longe', legalEntityId: w.other, start: FIRST_DAY });
    const resolved = await resolve(w.t.ctx, { kind: 'onboarding', relationshipId: elsewhere.relationshipId, date: FIRST_DAY });
    expect(resolved.template?.name).toBe('Integração (padrão)');
    expect(resolved.explanations.templates.map(item => item.outcome)).toEqual(['not_matched', 'selected']);
  });

  it('previews a draft for one relationship with the same resolver', async () => {
    const w = await world();
    const draft = await saveTemplateDraft(w.t.ctx, plant(w.le));
    const preview = await resolve(w.t.ctx, { templateId: draft.id, relationshipId: w.newcomer.relationshipId, date: FIRST_DAY });
    expect(preview.template).toMatchObject({ templateId: draft.id, number: 1 });
    expect(preview.items.find(item => item.key === 'welcome_kit')).toMatchObject({ actionSupported: true });
  });
});

describe('openJourney', () => {
  it('opens one Checklist with a Task per item, starts its Journey Action and is idempotent on the trigger', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w, { ref: 'same-trigger' });
    expect(opened).toMatchObject({ state: 'open', created: true });
    const again = await open(w, { ref: 'same-trigger' });
    expect(again).toMatchObject({ journeyId: opened.journeyId, created: false });
    const view = await journey(w.t.ctx, { id: opened.journeyId });
    expect(view.items.map(item => [item.key, item.dueOn])).toEqual([
      ['prepare', '2026-11-21'],
      ['welcome_kit', '2026-11-22'],
      ['buddy_meeting', '2026-11-25'],
      ['forklift_licence', '2026-11-26'],
    ]);
    expect(view.items.find(item => item.key === 'welcome_kit')).toMatchObject({ actionKey: ACTION, actionStatus: 'open' });
    expect([...w.action.records.keys()]).toEqual([`${opened.journeyId}:welcome_kit`]);
    expect(await eventsOf(w.t, 'journeys.journey.opened.v1')).toHaveLength(1);
    expect(await auditActions(w.t)).toEqual(expect.arrayContaining(['journeys.journey.opened', 'journeys.journey.open_repeated']));
  });

  it('completes the action\'s Task by record evidence once its owner says the record is done', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    const item = await itemOf(w, opened.journeyId, 'welcome_kit');
    const pending = (await pendingTasks(w.managerUser.ctx, {})).find(entry => entry.taskId === item.taskId)!;
    const notReady = await refusal(completeTask(w.managerUser.ctx, { taskId: item.taskId }, { expectedVersion: pending.version }));
    expect(notReady.code).toBe('domain_rule_violated');
    w.action.records.set(`${opened.journeyId}:welcome_kit`, 'done');
    await completeTask(w.managerUser.ctx, { taskId: item.taskId }, { expectedVersion: pending.version });
    await drainOutbox(w.t.ctx);
    expect(await itemOf(w, opened.journeyId, 'welcome_kit')).toMatchObject({ taskState: 'done', actionStatus: 'done' });
  });

  it('opens a proposed Journey hidden: no Inbox item, no action, until it is released', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w, { proposed: true });
    expect(opened.state).toBe('proposed');
    expect(await pendingTasks(w.managerUser.ctx, {})).toEqual([]);
    expect(w.action.records.size).toBe(0);
    expect(await eventsOf(w.t, 'journeys.journey.opened.v1')).toHaveLength(0);
    expect((await myJourneys(w.newcomerUser.ctx, {})).journeys).toEqual([]);
    expect((await board(w.t.ctx, {})).worklists.proposed).toEqual([opened.journeyId]);
    const released = await releaseJourney(w.t.ctx, { journeyId: opened.journeyId }, { expectedVersion: opened.version });
    expect(released.state).toBe('open');
    expect((await pendingTasks(w.managerUser.ctx, {})).length).toBeGreaterThan(0);
    expect(w.action.records.size).toBe(1);
    expect(await eventsOf(w.t, 'journeys.journey.opened.v1')).toHaveLength(1);
    expect(ruleOf(await refusal(releaseJourney(w.t.ctx, { journeyId: opened.journeyId })))).toBe('journey_not_proposed');
  });

  it('refuses a run without its primary Reference Date, and an unknown relationship', async () => {
    const w = await world();
    const missing = await refusal(openJourney(w.t.ctx, { kind: 'onboarding', relationshipId: w.newcomer.relationshipId, trigger: { kind: 'manual', ref: 'x' }, referenceDates: {} }));
    expect([missing.code, ruleOf(missing)]).toEqual(['invalid_input', 'reference_required']);
    const unknown = await refusal(openJourney(w.t.ctx, { kind: 'onboarding', relationshipId: newId(), trigger: { kind: 'manual', ref: 'y' }, referenceDates: { start_date: FIRST_DAY } }));
    expect(unknown.code).toBe('not_found');
  });
});

describe('roles, ad hoc Tasks and Waivers', () => {
  it('binds a Journey Role: its Tasks go to the holder, who sees them in My journeys', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    const bound = await bindRole(w.t.ctx, { journeyId: opened.journeyId, role: 'buddy', personId: w.buddy.personId }, { expectedVersion: opened.version });
    const view = await journey(w.t.ctx, { id: opened.journeyId });
    expect(view.roles).toMatchObject([{ role: 'buddy', personId: w.buddy.personId, name: 'Beto Padrinho' }]);
    expect(view.items.find(item => item.key === 'buddy_meeting')!.owners).toMatchObject([{ personId: w.buddy.personId }]);
    const buddyUser = await userFor(w.t, 'buddy', w.buddy.personId, ['huvela.self.use']);
    const mine = await myJourneys(buddyUser.ctx, {});
    expect(mine.journeys).toMatchObject([{ id: opened.journeyId, as: 'buddy' }]);
    expect(mine.journeys[0]!.items.map(item => item.key)).toEqual(['buddy_meeting']);
    expect(ruleOf(await refusal(bindRole(w.t.ctx, { journeyId: opened.journeyId, role: 'subject', personId: w.buddy.personId }, { expectedVersion: bound.version })))).toBe('role_name');
  });

  it('adds an ad hoc Task to one run', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    await addTask(w.t.ctx, {
      journeyId: opened.journeyId, title: 'Visita ao refeitório', phase: 'first_week', owner: { kind: 'line_manager', level: 1 },
      due: { kind: 'reference', reference: 'start_date', offset: 1, unit: 'calendar', direction: 'after' }, reason: 'Pedido da gestora',
    }, { expectedVersion: opened.version });
    expect(await itemOf(w, opened.journeyId, 'adhoc_1')).toMatchObject({ origin: 'ad_hoc', dueOn: '2026-11-24', title: 'Visita ao refeitório' });
  });

  it('waives an item with a reason; an exception opens a follow-up Task; never by the line manager', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    const waived = await waiveItem(w.t.ctx, { journeyId: opened.journeyId, itemKey: 'prepare', reasonClass: 'exception', note: 'Posto pronto desde a semana passada', followUpOn: day('2026-11-30') }, { expectedVersion: opened.version });
    expect(await itemOf(w, opened.journeyId, 'prepare')).toMatchObject({ taskState: 'waived', waiverReasonClass: 'exception', followUpOn: '2026-11-30' });
    expect(await itemOf(w, opened.journeyId, 'follow_up_prepare_1')).toMatchObject({ aboutItem: 'prepare', dueOn: '2026-11-30' });
    expect(await auditActions(w.t)).toContain('journeys.journey.item_waived');
    await grantFor(w.t, w.managerUser, { capabilities: ['huvela.journeys.waive'] });
    const own = await refusal(waiveItem(w.managerUser.ctx, { journeyId: opened.journeyId, itemKey: 'forklift_licence', reasonClass: 'not_applicable', note: 'x' }));
    expect([own.code, ruleOf(own)]).toEqual(['no_access', 'waiver_own_journey']);
    expect(ruleOf(await refusal(waiveItem(w.t.ctx, { journeyId: opened.journeyId, itemKey: 'prepare', reasonClass: 'not_applicable', note: 'again' }, { expectedVersion: waived.version })))).toBe('item_not_open');
    expect((await refusal(waiveItem(w.t.ctx, { journeyId: opened.journeyId, itemKey: 'nothing', reasonClass: 'not_applicable', note: 'x' }))).code).toBe('not_found');
  });
});

describe('Reference Dates', () => {
  it('previews a moved start date without changing anything, then applies it and keeps the original dates', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    const later = day('2026-11-30');
    const preview = await previewDateChange(w.t.ctx, { journeyId: opened.journeyId, referenceDates: { start_date: later } });
    expect(preview.changed).toEqual(['start_date']);
    expect(preview.moves.find(move => move.key === 'prepare')).toMatchObject({ from: '2026-11-21', to: '2026-11-28', alreadyMissed: false });
    expect((await itemOf(w, opened.journeyId, 'prepare')).dueOn).toBe('2026-11-21');
    await applyDateChange(w.t.ctx, { journeyId: opened.journeyId, referenceDates: { start_date: later }, reason: 'Exame admissional remarcado' }, { expectedVersion: opened.version });
    const view = await journey(w.t.ctx, { id: opened.journeyId });
    expect(view.referenceDates).toEqual({ start_date: later });
    expect(view.originalReferenceDates).toEqual({ start_date: FIRST_DAY });
    expect(view.items.find(item => item.key === 'prepare')).toMatchObject({ dueOn: '2026-11-28', originalDueOn: '2026-11-21' });
    expect(ruleOf(await refusal(previewDateChange(w.t.ctx, { journeyId: opened.journeyId, referenceDates: { last_day_worked: later } })))).toBe('date_change.unknown_reference');
    expect((await refusal(applyDateChange(w.t.ctx, { journeyId: opened.journeyId, referenceDates: { start_date: FIRST_DAY }, reason: 'x' }, { expectedVersion: opened.version }))).code).toBe('version_conflict');
  });
});

describe('cancellation and completion', () => {
  it('cancels open Tasks, asks the action to reverse and sends what needs a person to HR as reversal Tasks', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    w.action.records.set(`${opened.journeyId}:welcome_kit`, 'done');
    await completeAsManager(w, opened.journeyId, 'welcome_kit');
    await completeAsManager(w, opened.journeyId, 'prepare');
    await drainOutbox(w.t.ctx);
    const current = await journey(w.t.ctx, { id: opened.journeyId });
    const cancelled = await cancelJourney(w.t.ctx, { journeyId: opened.journeyId, reason: 'A pessoa desistiu da vaga' }, { expectedVersion: current.version });
    expect(cancelled.state).toBe('cancelling');
    expect(w.action.reversed).toEqual([`${opened.journeyId}:welcome_kit`]);
    const view = await journey(w.t.ctx, { id: opened.journeyId });
    expect(view.items.find(item => item.key === 'welcome_kit')).toMatchObject({ reversalOutcome: 'needs_human' });
    expect(view.items.find(item => item.key === 'prepare')).toMatchObject({ reversalOutcome: 'review' });
    expect(view.items.find(item => item.key === 'forklift_licence')).toMatchObject({ taskState: 'cancelled' });
    const reversals = view.items.filter(item => item.origin === 'reversal');
    expect(reversals.map(item => item.aboutItem).sort()).toEqual(['prepare', 'welcome_kit']);
    for (const item of reversals) {
      const pending = (await pendingTasks(w.t.ctx, {})).find(entry => entry.taskId === item.taskId)!;
      await completeTask(w.t.ctx, { taskId: item.taskId, evidence: CONFIRMED }, { expectedVersion: pending.version });
    }
    await drainOutbox(w.t.ctx);
    expect((await journey(w.t.ctx, { id: opened.journeyId })).state).toBe('cancelled');
    expect(await eventsOf(w.t, 'journeys.journey.cancelled.v1')).toHaveLength(1);
  });

  it('cancels a run with nothing to reverse at once', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w, { proposed: true });
    const cancelled = await cancelJourney(w.t.ctx, { journeyId: opened.journeyId, reason: 'Proposta descartada' }, { expectedVersion: opened.version });
    expect(cancelled.state).toBe('cancelled');
  });

  it('completes when every Task is closed', async () => {
    const w = await world();
    // Confirmations only (the shipped onboarding template's Journey Actions complete by their records).
    const due = { kind: 'reference' as const, reference: 'start_date', offset: 1, unit: 'calendar' as const, direction: 'after' as const };
    const confirm = (key: string, owner: { kind: 'line_manager'; level: 1 } | { kind: 'role'; role: string }) => ({
      key, title: key, phase: 'first_week', class: 'operational' as const, required: true, owner, due, dependsOn: [], conditions: [], completion: { kind: 'confirmation' as const },
    });
    const manager = { kind: 'line_manager' as const, level: 1 as const };
    const draft = await saveTemplateDraft(w.t.ctx, {
      kind: 'onboarding',
      name: 'Integração simples',
      selection: [{ kind: 'legal_entity', values: [w.le] }],
      definition: { phases: [{ key: 'first_week', title: 'Primeira semana' }], items: [confirm('a', manager), confirm('b', manager), confirm('c', manager), confirm('d', { kind: 'role', role: 'subject' })] },
    });
    await publishTemplate(w.t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
    const opened = await open(w, { relationshipId: w.office.relationshipId });
    const view = await journey(w.t.ctx, { id: opened.journeyId });
    for (const item of view.items) {
      const pending = (await pendingTasks(w.managerUser.ctx, {})).find(entry => entry.taskId === item.taskId);
      if (pending) await completeTask(w.managerUser.ctx, { taskId: item.taskId, evidence: CONFIRMED }, { expectedVersion: pending.version });
    }
    const subjectTask = view.items.find(item => item.ownerRole === 'subject')!;
    const mine = (await pendingTasks(w.officeUser.ctx, {})).find(entry => entry.taskId === subjectTask.taskId)!;
    await completeTask(w.officeUser.ctx, { taskId: subjectTask.taskId, evidence: CONFIRMED }, { expectedVersion: mine.version });
    await drainOutbox(w.t.ctx);
    const done = await journey(w.t.ctx, { id: opened.journeyId });
    expect(done).toMatchObject({ state: 'completed', progress: { done: 4, total: 4 } });
    expect(await eventsOf(w.t, 'journeys.journey.completed.v1')).toHaveLength(1);
    const figures = await metrics(w.t.ctx, { from: day('2026-11-01'), until: day('2026-11-30') });
    expect(figures).toMatchObject({ opened: 1, completed: 1, cancelled: 0, running: 0 });
  });
});

describe('reads', () => {
  it('shows HR the board, the Person\'s Journeys, the subject their plan and the manager their team', async () => {
    const w = await world();
    await publishPlant(w);
    const opened = await open(w);
    const shown = await board(w.t.ctx, {});
    expect(shown.cards).toMatchObject([{ id: opened.journeyId, personName: 'Nilo Novato', phase: { key: 'before_start' }, progress: { done: 0, total: 4 } }]);
    expect(shown.worklists.startingSoon).toEqual([opened.journeyId]);
    expect((await journeysOf(w.t.ctx, { personId: w.newcomer.personId })).map(card => card.id)).toEqual([opened.journeyId]);
    expect((await myJourneys(w.newcomerUser.ctx, {})).journeys, 'a pre-hire has no self access yet').toEqual([]);
    const office = await open(w, { relationshipId: w.office.relationshipId });
    const mine = await myJourneys(w.officeUser.ctx, {});
    expect(mine.journeys).toMatchObject([{ id: office.journeyId, as: 'subject' }]);
    expect(mine.journeys[0]!.items).toHaveLength(3);
    expect((await teamJourneys(w.managerUser.ctx, {})).map(card => card.id)).toContain(office.journeyId);
  });

  it('lists what a relationship holds from every Holdings source, and a source that fails', async () => {
    const w = await world();
    perTest.push(registerHoldingsSource({
      kind: 'journeys.test_keys', owner: 'journeys', dataClass: 'employment',
      async find(_ctx, input) {
        return [{ kind: 'journeys.test_keys', label: 'Chave do armário 12', ref: input.relationshipId, command: 'journeys.returnKey', proposedAction: 'return', due: null }];
      },
    }));
    perTest.push(registerHoldingsSource({ kind: 'journeys.test_broken', owner: 'journeys', dataClass: 'employment', async find() {
      throw new Error('down');
    } }));
    const held = await holdings(w.t.ctx, { relationshipId: w.newcomer.relationshipId, date: FIRST_DAY });
    expect(held.holdings).toMatchObject([{ label: 'Chave do armário 12', proposedAction: 'return', source: 'journeys.test_keys' }]);
    expect(held.sources).toEqual([
      { kind: 'assets.custody', owner: 'assets', answered: true },
      { kind: 'assets.work_access', owner: 'assets', answered: true },
      { kind: 'safety.ppe_issue', owner: 'safety', answered: true },
      { kind: 'journeys.test_keys', owner: 'journeys', answered: true },
      { kind: 'journeys.test_broken', owner: 'journeys', answered: false },
    ]);
  });
});

describe('Processing Registry', () => {
  it('declares Journeys, their items and roles', () => {
    const declared = privacyDeclarations.find(item => item.declaration.activity === 'journeys.journeys');
    expect(declared).toMatchObject({ module: 'journeys', declaration: { dataClasses: ['employment'], legalBasis: 'contract' } });
  });
});

/** A Journey about the matrix's subject, opened by the arranging user. */
async function arrangeJourney(t: TestContext, relationshipId?: Id): Promise<Id> {
  await ensureDefaults(t.ctx);
  const subject = relationshipId ?? (await (async () => {
    const [le] = await testLegalEntities(t, 1);
    return t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START }).relationshipId;
  })());
  const employment = await t.people.employment(t.ctx as never, { relationshipId: subject });
  const template = plant(employment!.legalEntityId);
  const draft = await saveTemplateDraft(t.ctx, { ...template, definition: { ...template.definition, items: [template.definition.items[0]!] } });
  const published = await publishTemplate(t.ctx, { templateId: draft.id }, { expectedVersion: draft.version });
  const opened = await openJourney(t.ctx, { kind: 'onboarding', relationshipId: subject, trigger: { kind: 'manual', ref: `matrix-${newId()}` }, referenceDates: { start_date: FIRST_DAY }, templateVersionId: published.current!.id });
  return opened.journeyId;
}

describe('access cases', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/[id]',
    route: journeyRoute,
    arrange: async t => ({ params: { id: await arrangeJourney(t) } }),
    population: { capability: 'huvela.journeys.view', arrange: async (t, subject) => ({ request: { params: { id: await arrangeJourney(t, subject.relationshipId) } } }) },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/of',
    route: ofRoute,
    arrange: async (t) => {
      const id = await arrangeJourney(t);
      const found = await journey(t.ctx, { id });
      return { query: { personId: found.personId } };
    },
    anotherOrganization: response => expect(response.body).toEqual([]),
    population: {
      capability: 'huvela.journeys.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeJourney(t, subject.relationshipId);
        return { request: { query: { personId: subject.personId } }, markers: [subject.relationshipId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/board',
    route: boardRoute,
    arrange: async (t) => {
      await arrangeJourney(t);
      return {};
    },
    anotherOrganization: response => expect(response.body).toMatchObject({ cards: [] }),
    population: {
      capability: 'huvela.journeys.view',
      expect: 'absent',
      arrange: async (t, subject) => {
        await arrangeJourney(t, subject.relationshipId);
        return { request: {}, markers: [subject.relationshipId] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/resolve',
    route: resolveRoute,
    arrange: async (t) => {
      await ensureDefaults(t.ctx);
      const [le] = await testLegalEntities(t, 1);
      const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START });
      return { query: { kind: 'onboarding', relationshipId: subject.relationshipId, date: FIRST_DAY } };
    },
    population: {
      capability: 'huvela.journeys.configure',
      arrange: async (t, subject) => {
        await ensureDefaults(t.ctx);
        return { request: { query: { kind: 'onboarding', relationshipId: subject.relationshipId, date: FIRST_DAY } }, markers: ['onboarding'] };
      },
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/holdings',
    route: holdingsRoute,
    arrange: async (t) => {
      const [le] = await testLegalEntities(t, 1);
      const subject = t.people.addRelationship({ name: 'Rita Matriz', legalEntityId: le!, start: START });
      return { query: { relationshipId: subject.relationshipId, date: FIRST_DAY } };
    },
    population: {
      capability: 'huvela.journeys.view',
      arrange: async (_t, subject) => ({ request: { query: { relationshipId: subject.relationshipId, date: FIRST_DAY } }, markers: [subject.relationshipId] }),
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/mine',
    route: mineRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toMatchObject({ linked: false, journeys: [] }),
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/journeys/team',
    route: teamRoute,
    arrange: async () => ({}),
    anotherOrganization: response => expect(response.body).toEqual([]),
  });
});
