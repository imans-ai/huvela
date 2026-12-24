/**
 * Operation group `results` of the `climate` area through its entry point (ADR 0130): results read
 * only from the Release and through the viewer's lens (owners at close, Grant readers by `scopesOf`
 * from leadership, Unit Heads of today from managers, the audience's total at everyone); the delta
 * against the previous Round of the Series; the trend; stages and the share date; exports; Drop
 * Signals; typed errors and audit events.
 */
import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  type RoundResultsView, SHIPPED_ITEMS, SHIPPED_TEMPLATES, advanceSharing, closeRound, exportResults, myInvitations, mySharedResults, openRound,
  comparisonRounds, releasedThemes, roundResults, saveSeries, scheduleRound, seriesTrend, teamResults,
} from '../../../server/areas/climate';
import { climateDropSignal, climateResultStage } from '../../../server/areas/climate/results/schema';
import { climateRound } from '../../../server/areas/climate/rounds/schema';
import { grantAccess, listProfiles, registerUnitTree } from '../../../server/kernel/access';
import type { Id } from '../../../server/kernel/ids';
import { myNotifications } from '../../../server/kernel/notifications';
import { drainOutbox } from '../../../server/kernel/outbox';
import { TOTAL_VIEW, readRelease, submitAnswers } from '../../../server/kernel/questionnaire';
import { runDue } from '../../../server/kernel/scheduler';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, expectAuditEvent, expectImmutable, grantFor, linkFor, seen } from '../../support';
import { EVERYONE, MAINTENANCE, type Member, PLANT, PRODUCTION, SALES, type World, days, window, world } from './world';

const READ: PermissionCode = 'huvela.climate_results.read';
const TEAM: PermissionCode = 'huvela.climate_results.team';
const EXPORT: PermissionCode = 'huvela.climate_results.export';
const MANAGE: PermissionCode = 'huvela.climate.manage';
const VIEW: PermissionCode = 'huvela.climate.view';

const ITEMS = SHIPPED_TEMPLATES.find(template => template.key === 'general_climate')!.content.elements.flatMap(element => (element.kind === 'bank' ? [element.key] : []));

/**
 * Every bank item of the general climate survey around one point (the negatively worded ones
 * reversed), eNPS around `enps`: the n-th respondent answers one below, at or one above, so that no
 * small group answers as one (the joint rule would hide it).
 */
function answers(point: number, enps: number, n: number): Record<string, number> {
  const spread = (n % 3) - 1;
  const at = Math.min(5, Math.max(1, point + spread));
  const out: Record<string, number> = {};
  for (const key of ITEMS) {
    const item = SHIPPED_ITEMS.find(entry => entry.key === key)!;
    const id = `b_${key.replace(/^bank\./, '').replaceAll('.', '_')}`;
    out[id] = item.type === 'nps' ? Math.min(10, Math.max(0, enps + spread)) : item.polarity === 'negative' ? 6 - at : at;
  }
  return out;
}

async function answerAll(members: readonly Member[], point: number, enps: number) {
  let n = 0;
  for (const member of members) {
    if (!member.user) continue;
    const [invitation] = await myInvitations(member.user.ctx, {});
    n += 1;
    if (invitation) await submitAnswers(member.user.ctx, { admissionId: invitation.admissionId, answers: answers(point, enps, n) as never });
  }
}

let added = 0;
/** One more colleague with a Host User in a unit of the world. */
async function addMember(w: World, unit: Id): Promise<Member> {
  added += 1;
  const relationship = w.t.people.addRelationship({ name: `Colega ${added}`, legalEntityId: w.entity, start: LocalDate.parse('2021-03-01'), unitIds: [unit] });
  const user = await w.t.asUser({ id: `results-colleague-${added}` }, { permissions: ['huvela.self.use'] });
  await linkFor(w.t, user, relationship.personId);
  return { personId: relationship.personId, relationshipId: relationship.relationshipId, user };
}

const extras = new WeakMap<World, Member[]>();
const everyone = (w: World) => [...w.production, ...w.maintenance, ...w.quality, ...w.plant, ...w.sales, ...(extras.get(w) ?? [])];

/** Runs one Round of the Series to its close: opened now, answered, closed two weeks later; the release reaction delivered. */
async function runRound(w: World, seriesId: Id | null, point: number, enps: number, options: { comparisonRoundId?: Id; shareReportingGroup?: boolean } = {}, actor = w.t): Promise<Id> {
  const scheduled = await scheduleRound(actor.ctx, {
    surveyId: w.annual.id,
    seriesId,
    identityMode: 'anonymous',
    audience: EVERYONE,
    dimensions: ['unit_top', 'reporting_group'],
    unitLevel: 1,
    ...options,
    ...window(w),
  });
  const opened = await openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version });
  await answerAll(everyone(w), point, enps);
  w.clock.advance(days(14));
  await closeRound(w.t.ctx, { roundId: opened.id }, { expectedVersion: opened.version });
  await drainOutbox(w.t.ctx);
  return opened.id;
}

/**
 * A Series of two Rounds: the second one lower on every Theme and on eNPS. With `grown` (the
 * default), two more technicians and one more seller bring every group to 10 or more answers, so
 * that every cell shows its figures; without, the residual (8) and Sales (9) show bands only.
 */
async function twoRounds(options: { grown?: boolean } = {}) {
  const w = await world();
  if (options.grown !== false) extras.set(w, [await addMember(w, MAINTENANCE), await addMember(w, MAINTENANCE), await addMember(w, SALES)]);
  const series = await saveSeries(w.t.ctx, { surveyId: w.annual.id, cadenceDays: 91 });
  const first = await runRound(w, series.id, 5, 9);
  w.clock.advance(days(30));
  const second = await runRound(w, series.id, 2, 6);
  return { w, seriesId: series.id, first, second };
}

let users = 0;
async function reader(w: World, permissions: readonly PermissionCode[], grant?: { capabilities: readonly PermissionCode[]; unitIds?: readonly Id[] }): Promise<TestContext> {
  users += 1;
  const user = await w.t.asUser({ id: `results-reader-${users}` }, { permissions: [...permissions] });
  if (grant) await grantFor(w.t, user, { capabilities: grant.capabilities, dataClasses: [], ...(grant.unitIds ? { unitIds: grant.unitIds } : {}) });
  return user;
}

/** A user holding a reference Access Profile over everyone, given by the access administrator. */
async function holderOf(w: World, profile: string, permissions: readonly PermissionCode[]): Promise<TestContext> {
  users += 1;
  const user = await w.t.asUser({ id: `results-profile-${users}` }, { permissions: [...permissions] });
  const admin = await accessAdministrator(w.t);
  await seen(user);
  const found = (await listProfiles(admin.ctx, {})).find(item => item.key === profile);
  if (!found) throw new TypeError(`No profile ${profile}`);
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: found.id, justification: 'Every company of the test', reason: 'Test Grant' });
  return user;
}

/** The head of a unit with a Host User holding the manager lens. */
async function headOf(w: World, unit: Id, name: string): Promise<TestContext> {
  const relationship = w.t.people.addRelationship({ name, legalEntityId: w.entity, start: LocalDate.parse('2020-01-01'), unitIds: [unit] });
  w.t.people.setUnitHead(unit, relationship.relationshipId);
  users += 1;
  const user = await w.t.asUser({ id: `results-head-${users}`, name }, { permissions: [TEAM, 'huvela.self.use'] });
  await linkFor(w.t, user, relationship.personId);
  return user;
}

type Row = RoundResultsView['rows'][number];
const totalRow = (view: { rows: readonly Row[] }) => view.rows.find(row => row.depth === 0);
const productionRow = (view: { rows: readonly Row[] }) => view.rows.find(row => row.depth === 2 && row.labels.some(label => label.dimension === 'reporting_group' && label.kind === 'unit'));
const residualRow = (view: { rows: readonly Row[] }) => view.rows.find(row => row.labels.some(label => label.kind === 'residual'));
const unitTopRow = (view: { rows: readonly Row[] }, unit: Id) => view.rows.find(row => row.depth === 1 && row.labels.length === 1 && row.labels[0]?.value === unit);

/** Every cell key of a Round's Release. */
async function releaseKeys(w: World, roundId: Id): Promise<Set<string>> {
  const [round] = await w.t.db.select().from(climateRound).where(eq(climateRound.id, roundId));
  const keys = new Set<string>();
  for (const view of [TOTAL_VIEW, 'by_unit_top', 'hierarchy']) {
    for (const cell of (await readRelease(w.t.ctx, { collectionId: round!.collectionId!, view })).cells) keys.add(cell.key);
  }
  return keys;
}

/** The tree under the test world's plant, for a Grant over units (the test structure has no units of its own). */
function serveUnits(): () => void {
  return registerUnitTree({ descendants: async (_ctx, { unitIds }) => [...unitIds, ...(unitIds.includes(PLANT) ? [PRODUCTION] : [])] });
}

const notificationsOf = async (user: TestContext, type: string) => (await myNotifications(user.ctx, { limit: 200 })).items.filter(item => item.type === type);

describe('reading a Round\'s results', () => {
  it('pins a readable baseline for a standalone Round and compares only qualified cells readable in both Releases', async () => {
    const w = await world();
    extras.set(w, [await addMember(w, MAINTENANCE), await addMember(w, MAINTENANCE), await addMember(w, SALES)]);
    const first = await runRound(w, null, 5, 9);
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const leadership = await reader(w, [READ, MANAGE], { capabilities: [READ] });
    expect((await comparisonRounds(owner.ctx, {})).map(round => round.roundId)).toEqual([first]);
    expect(await comparisonRounds(leadership.ctx, {})).toEqual([]);
    w.clock.advance(days(30));
    await expect(scheduleRound(leadership.ctx, {
      surveyId: w.annual.id, comparisonRoundId: first, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w),
    })).rejects.toMatchObject({ details: { rule: 'comparison_unavailable' } });
    const second = await runRound(w, null, 2, 6, { comparisonRoundId: first }, owner);
    const result = await roundResults(owner.ctx, { roundId: second });
    expect(result.previous?.roundId).toBe(first);
    expect(totalRow(result)?.themes.workload).toMatchObject({ delta: { points: -100 } });
    expect(residualRow(result)?.themes.workload).toMatchObject({ delta: { points: -100 } });
    await advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: 1 });
    const withoutBaseline = await roundResults(leadership.ctx, { roundId: second });
    expect(withoutBaseline.previous).toBeNull();
    expect(totalRow(withoutBaseline)?.themes.workload).toMatchObject({ delta: null });
  });
  it('shows owners every cell from the close, with Themes, eNPS, deltas against the previous Round and the difference from the total', async () => {
    const { w, first, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE, VIEW, EXPORT], { capabilities: [READ, MANAGE] });
    const view = await roundResults(owner.ctx, { roundId: second });
    expect(view.outcome).toBe('released');
    expect(view.sharing).toMatchObject({ stage: 'owners', version: 1 });
    expect(view.view).toBe('hierarchy');
    expect(view.previous?.roundId).toBe(first);
    const total = totalRow(view)!;
    expect(total.answered).toEqual({ exact: 30 });
    expect(total.themes.workload).toMatchObject({ state: 'value', value: 0, delta: { points: -100, small: false }, vsTotal: null });
    expect(total.enps).toMatchObject({ state: 'value', delta: { small: false } });
    if (total.enps.state !== 'value') throw new TypeError('eNPS is shown');
    expect(total.enps.value).toBeLessThan(0);
    expect(total.enps.delta!.points).toBeLessThanOrEqual(-15);
    const production = productionRow(view)!;
    expect(production.themes.workload).toMatchObject({ state: 'value', value: 0, vsTotal: 0, delta: { points: -100 } });
    expect(production.comparison).toBe('compared');
    expect(residualRow(view)!.comparison).toBe('compared');
    expect(view.coverage).toMatchObject({ inScope: 33, reachable: 30 });
    expect(view.participation).toBe(100);
    expect(view.items.length).toBeGreaterThan(30);
    expect(view.canAdvance).toBe(true);
    expect(view.canExport).toBe(true);
    // No row outside the Release, and nobody named.
    const keys = await releaseKeys(w, second);
    for (const row of view.rows) expect(keys.has(row.key)).toBe(true);
    for (const member of everyone(w)) expect(JSON.stringify(view)).not.toContain(member.personId);
  });

  it('shows exactly what the Release shows: a hidden or band-only figure is a state, never a value', async () => {
    const { w, second } = await twoRounds({ grown: false });
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const view = await roundResults(owner.ctx, { roundId: second });
    const [round] = await w.t.db.select().from(climateRound).where(eq(climateRound.id, second));
    const cells = new Map<string, Awaited<ReturnType<typeof readRelease>>['cells'][number]>();
    for (const key of [TOTAL_VIEW, 'by_unit_top', 'hierarchy']) for (const cell of (await readRelease(w.t.ctx, { collectionId: round!.collectionId!, view: key })).cells) cells.set(cell.key, cell);
    expect(view.rows.length).toBeGreaterThan(3);
    let states = 0;
    for (const row of view.rows) {
      const cell = cells.get(row.key)!;
      expect(row.state).toBe(cell.decision);
      for (const theme of view.themes) {
        const value = cell.decision === 'shown' ? cell.composites[theme.code] ?? null : null;
        const metric = row.themes[theme.code]!;
        if (value === null) {
          expect(metric.state).toBe('hidden');
          states += 1;
        }
        else expect(metric).toMatchObject({ state: 'value', value });
      }
    }
    // The residual (8) and Sales (9) are under the detail minimum: their Themes read "fewer than 10 answers".
    expect(states).toBeGreaterThan(0);
    expect(residualRow(view)!.themes.workload).toEqual({ state: 'hidden', minimum: 10 });
  });

  it('gives the other views on request and refuses a view the plan does not hold', async () => {
    const { w, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const byTop = await roundResults(owner.ctx, { roundId: second, view: 'by_unit_top' });
    expect(byTop.rows.map(row => row.depth)).toEqual([0, 1, 1]);
    const total = await roundResults(owner.ctx, { roundId: second, view: 'total' });
    expect(total.rows).toHaveLength(1);
    await expect(roundResults(owner.ctx, { roundId: second, view: 'by_tenure_band' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses a Round that released nothing yet, and someone without the Host Permission', async () => {
    const w = await world();
    const scheduled = await scheduleRound(w.t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) });
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    await expect(roundResults(owner.ctx, { roundId: scheduled.id })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'round_not_released' } });
    const employee = w.sales[0]!.user!;
    await expect(roundResults(employee.ctx, { roundId: scheduled.id })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('who reads which cell', () => {
  it('shares only the opted-in respondent’s frozen Reporting Group Themes at everyone, without bypassing suppression', async () => {
    const w = await world();
    const first = await runRound(w, null, 5, 9);
    w.clock.advance(days(30));
    const second = await runRound(w, null, 2, 6, { shareReportingGroup: true });
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const employee = w.production[0]!.user!;
    const technician = w.maintenance[0]!.user!;
    const resultOf = async (user: TestContext, id: Id) => (await mySharedResults(user.ctx, {})).find(round => round.roundId === id);
    await advanceSharing(owner.ctx, { roundId: first, stage: 'everyone' }, { expectedVersion: 1 });
    expect(await resultOf(employee, first)).toMatchObject({ shared: true, reportingGroup: null });
    await advanceSharing(owner.ctx, { roundId: second, stage: 'managers' }, { expectedVersion: 1 });
    expect(await resultOf(employee, second)).toMatchObject({ shared: false, reportingGroup: null });
    await advanceSharing(owner.ctx, { roundId: second, stage: 'everyone' }, { expectedVersion: 3 });
    expect((await resultOf(employee, second))?.reportingGroup).toEqual({
      state: 'shown', labels: expect.arrayContaining([expect.objectContaining({ dimension: 'reporting_group', kind: 'unit' })]),
      themes: expect.objectContaining({ workload: 0 }),
    });
    expect((await resultOf(technician, second))?.reportingGroup).toEqual({ state: 'hidden' });
  });

  it('opens a Round stage by stage: owners, then Grant readers by scope, then Unit Heads of today, then the audience', async () => {
    const { w, second } = await twoRounds();
    const restore = serveUnits();
    try {
      const owner = await reader(w, [READ, MANAGE, VIEW], { capabilities: [READ, MANAGE] });
      const executive = await reader(w, [READ], { capabilities: [READ] });
      const plantPartner = await reader(w, [READ], { capabilities: [READ], unitIds: [PLANT] });
      const productionHead = await headOf(w, PRODUCTION, 'Coordenadora da Produção');
      const plantHead = await headOf(w, PLANT, 'Gerente da Fábrica');
      const respondent = w.production[0]!.user!;

      // Owners only.
      await expect(roundResults(executive.ctx, { roundId: second })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'results_not_readable', stage: 'owners' } });
      await expect(roundResults(plantPartner.ctx, { roundId: second })).rejects.toMatchObject({ code: 'no_access' });
      expect(await teamResults(productionHead.ctx, {})).toEqual([]);
      expect((await mySharedResults(respondent.ctx, {})).find(entry => entry.roundId === second)).toMatchObject({ shared: false, total: null });

      // Leadership: every Grant reader, within the scope of the Grant.
      let version = (await roundResults(owner.ctx, { roundId: second })).sharing.version;
      const leadership = await advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: version });
      expect(leadership).toMatchObject({ stage: 'leadership', version: 2 });
      version = leadership.version;
      const whole = await roundResults(executive.ctx, { roundId: second });
      expect(totalRow(whole)).toBeDefined();
      const partial = await roundResults(plantPartner.ctx, { roundId: second });
      expect(totalRow(partial)).toBeUndefined();
      expect(partial.rows.map(row => row.depth).sort()).toEqual([1, 2, 2]);
      expect(unitTopRow(partial, PLANT)).toBeDefined();
      expect(partial.views.filter(entry => entry.readable).map(entry => entry.key).sort()).toEqual(['by_unit_top', 'hierarchy']);
      expect(await teamResults(productionHead.ctx, {})).toEqual([]);

      // Managers: the head of Production reads Production; the head of the plant, the plant and its groups.
      await advanceSharing(owner.ctx, { roundId: second, stage: 'managers' }, { expectedVersion: version });
      expect(await teamResults(productionHead.ctx, {})).toEqual([]);
      w.clock.advance(days(8));
      const [mine] = await teamResults(productionHead.ctx, {});
      expect(mine!.rows.map(row => row.depth)).toEqual([2]);
      expect(productionRow(mine!)).toBeDefined();
      // Not shared with everyone: no Organization total to compare with.
      expect(productionRow(mine!)!.themes.workload).toMatchObject({ state: 'value', vsTotal: null });
      const [plant] = await teamResults(plantHead.ctx, {});
      expect(plant!.rows.map(row => row.depth)).toEqual([1, 2, 2]);
      // A former head keeps nothing.
      w.t.people.setUnitHead(PRODUCTION, null);
      expect(await teamResults(productionHead.ctx, {})).toEqual([]);
      w.t.people.setUnitHead(PLANT, null);

      // Everyone: the audience sees the total.
      await advanceSharing(owner.ctx, { roundId: second, stage: 'everyone' }, { expectedVersion: 3 });
      const [shared] = (await mySharedResults(respondent.ctx, {})).filter(entry => entry.roundId === second);
      expect(shared).toMatchObject({ shared: true, late: false, insufficient: false });
      expect(shared!.total?.themes.workload).toMatchObject({ state: 'value', value: 0 });
      expect(shared!.total?.participation).toBe(100);
      expect(await notificationsOf(respondent, 'climate.results_shared')).toHaveLength(1);
      // A former member of the audience sees nothing.
      const someone = w.t.people.addPerson({ name: 'Sem vínculo' });
      const outsider = await w.t.asUser({ id: 'results-outsider' }, { permissions: ['huvela.self.use'] });
      await linkFor(w.t, outsider, someone);
      expect(await mySharedResults(outsider.ctx, {})).toEqual([]);
    }
    finally {
      restore();
    }
  });

  it('gives the HR generalist profile no results, the results reader profile every cell from leadership', async () => {
    const { w, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    await advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: 1 });
    const generalist = await holderOf(w, 'hr_generalist', [READ, VIEW]);
    await expect(roundResults(generalist.ctx, { roundId: second })).rejects.toMatchObject({ code: 'no_access' });
    const resultsReader = await holderOf(w, 'climate.results_reader', [READ]);
    expect(totalRow(await roundResults(resultsReader.ctx, { roundId: second }))).toBeDefined();
  });
});

describe('sharing in stages', () => {
  it('records each stage once, never backwards, with an audit event, under the sharing version', async () => {
    const { w, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    await expectAuditEvent(w.t, {
      action: 'climate.results.shared',
      subject: { kind: 'climate_round', id: second },
      changed: [expect.objectContaining({ field: 'climate_result_stage.stage', to: 'leadership' }), expect.objectContaining({ field: 'climate_result_stage.stage', to: 'managers' })],
    }, () => advanceSharing(owner.ctx, { roundId: second, stage: 'managers' }, { expectedVersion: 1 }));
    await expect(advanceSharing(owner.ctx, { roundId: second, stage: 'everyone' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: 3 })).rejects.toMatchObject({
      code: 'domain_rule_violated',
      details: { rule: 'stage_reached' },
    });
    const viewer = await reader(w, [READ]);
    await expect(advanceSharing(viewer.ctx, { roundId: second, stage: 'everyone' })).rejects.toMatchObject({ code: 'no_permission' });
    const history = (await roundResults(owner.ctx, { roundId: second })).sharing.history;
    expect(history.map(entry => [entry.stage, entry.at !== null])).toEqual([['owners', true], ['leadership', true], ['managers', true], ['everyone', false]]);
    await expectImmutable(w.t, climateResultStage);
  });

  it('tells whoever scheduled the Round once the promised date has passed without sharing with everyone', async () => {
    const { w, second } = await twoRounds();
    const respondent = w.production[0]!.user!;
    w.clock.advance(days(8));
    await runDue(w.t.ctx);
    // Both Rounds of the Series passed their promised date unshared: one notice each.
    const missed = await notificationsOf(w.t, 'climate.share_date_missed');
    expect(missed.filter(item => item.link?.includes(second))).toHaveLength(1);
    expect((await mySharedResults(respondent.ctx, {})).find(entry => entry.roundId === second)).toMatchObject({ shared: false, late: true });
  });

  it('refuses to share a Round that released nothing', async () => {
    const w = await world();
    const scheduled = await scheduleRound(w.t.ctx, { surveyId: w.annual.id, identityMode: 'anonymous', audience: EVERYONE, dimensions: [], ...window(w) });
    const opened = await openRound(w.t.ctx, { roundId: scheduled.id }, { expectedVersion: scheduled.version });
    await expect(advanceSharing(w.t.ctx, { roundId: opened.id, stage: 'leadership' })).rejects.toMatchObject({ details: { rule: 'round_not_released' } });
    // Nobody answered: the Release is insufficient, and there is nothing to share.
    w.clock.advance(days(14));
    await closeRound(w.t.ctx, { roundId: opened.id }, { expectedVersion: opened.version });
    await expect(advanceSharing(w.t.ctx, { roundId: opened.id, stage: 'leadership' })).rejects.toMatchObject({ details: { rule: 'round_not_released' } });
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    expect(await roundResults(owner.ctx, { roundId: opened.id })).toMatchObject({ outcome: 'insufficient', rows: [] });
  });
});

describe('Drop Signals', () => {
  it('notifies custom Grant holders only for the cells their scopes reach in both Releases, once per cell', async () => {
    const restore = serveUnits();
    try {
      const { w, first, second } = await twoRounds();
      const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
      const partner = await headOf(w, PRODUCTION, 'Gerente da Produção');
      const scoped = await partner.asUser(partner.session.user, { permissions: [READ, TEAM] });
      await grantFor(w.t, scoped, { capabilities: [READ], dataClasses: [], unitIds: [PRODUCTION] });
      await grantFor(w.t, scoped, { capabilities: [READ], dataClasses: [], unitIds: [PRODUCTION] });
      const outside = await reader(w, [READ], { capabilities: [READ], unitIds: [MAINTENANCE] });
      await advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: 1 });
      expect(await notificationsOf(scoped, 'climate.drop_signal')).toEqual([]);
      await advanceSharing(owner.ctx, { roundId: first, stage: 'leadership' }, { expectedVersion: 1 });
      const notices = await notificationsOf(scoped, 'climate.drop_signal');
      expect(notices).toHaveLength(1);
      expect(notices[0]).toMatchObject({ params: {}, link: `/huvela/climate/rounds/${second}/results` });
      expect(await notificationsOf(outside, 'climate.drop_signal')).toEqual([]);
      w.clock.advance(days(8));
      await advanceSharing(owner.ctx, { roundId: first, stage: 'managers' }, { expectedVersion: 2 });
      await advanceSharing(owner.ctx, { roundId: second, stage: 'everyone' }, { expectedVersion: 2 });
      expect(await notificationsOf(scoped, 'climate.drop_signal')).toHaveLength(1);
      expect(await notificationsOf(scoped, 'climate.drop_signal_team')).toHaveLength(0);
    }
    finally {
      restore();
    }
  });

  it('are computed when the Release is stored, for cells shown in both Rounds, and told once per reader as each stage opens their cells', async () => {
    const { w, first, second } = await twoRounds();
    const signals = await w.t.db.select().from(climateDropSignal).where(eq(climateDropSignal.roundId, second));
    // Every group shows 10 or more answers in both Rounds: each fell on eNPS and on every Theme.
    const byMatch = new Map<string, string[]>();
    for (const signal of signals) byMatch.set(signal.match, [...(byMatch.get(signal.match) ?? []), signal.metric]);
    const productionMatch = `reporting_group=${PLANT}/${PRODUCTION}/unit|unit_top=${PLANT}`;
    expect([...byMatch.keys()]).toEqual(expect.arrayContaining([TOTAL_VIEW, `unit_top=${PLANT}`, `unit_top=${SALES}`, productionMatch]));
    expect(byMatch.get(TOTAL_VIEW)).toEqual(expect.arrayContaining(['enps', 'workload', 'manager']));
    // The first Round has no previous one: nothing.
    expect(await w.t.db.select().from(climateDropSignal).where(eq(climateDropSignal.roundId, first))).toEqual([]);
    await expectImmutable(w.t, climateDropSignal);

    // Scheduling without a scoped result Grant does not make someone a recipient.
    const scheduler = await notificationsOf(w.t, 'climate.drop_signal');
    expect(scheduler).toEqual([]);

    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const productionHead = await headOf(w, PRODUCTION, 'Coordenadora da Produção');
    const view = await roundResults(owner.ctx, { roundId: second });
    expect(view.signals).toHaveLength(signals.length);
    await advanceSharing(owner.ctx, { roundId: second, stage: 'leadership' }, { expectedVersion: 1 });
    expect(await notificationsOf(productionHead, 'climate.drop_signal_team')).toEqual([]);
    await advanceSharing(owner.ctx, { roundId: second, stage: 'managers' }, { expectedVersion: 2 });
    expect(await notificationsOf(productionHead, 'climate.drop_signal_team')).toEqual([]);
    w.clock.advance(days(8));
    await runDue(w.t.ctx);
    expect(await notificationsOf(productionHead, 'climate.drop_signal_team')).toEqual([]);
    await advanceSharing(owner.ctx, { roundId: second, stage: 'everyone' }, { expectedVersion: 3 });
    expect(await notificationsOf(w.t, 'climate.drop_signal')).toEqual([]);
    const [uncompared] = await teamResults(productionHead.ctx, {});
    expect(uncompared!.signals).toEqual([]);
    expect(productionRow(uncompared!)!.themes.workload).toMatchObject({ state: 'value', delta: null });
    await advanceSharing(owner.ctx, { roundId: first, stage: 'managers' }, { expectedVersion: 1 });
    const told = await notificationsOf(productionHead, 'climate.drop_signal_team');
    expect(told).toHaveLength(1);
    expect(told[0]!.params).toEqual({});
    const [team] = await teamResults(productionHead.ctx, {});
    expect(team!.signals).toHaveLength(byMatch.get(productionMatch)!.length);
    expect(team!.signals.every(signal => signal.cellKey === productionRow(team!)!.key)).toBe(true);
    const restore = serveUnits();
    try {
      const newReader = await productionHead.asUser(productionHead.session.user, { permissions: [READ, TEAM] });
      await grantFor(w.t, newReader, { capabilities: [READ], dataClasses: [], unitIds: [PRODUCTION] });
      await advanceSharing(owner.ctx, { roundId: first, stage: 'everyone' }, { expectedVersion: 3 });
      expect(await notificationsOf(newReader, 'climate.drop_signal')).toEqual([]);
      expect(await notificationsOf(newReader, 'climate.drop_signal_team')).toHaveLength(1);
    }
    finally {
      restore();
    }
  });

  it('stay silent when nothing fell far enough', async () => {
    const w = await world();
    const series = await saveSeries(w.t.ctx, { surveyId: w.annual.id, cadenceDays: 91 });
    await runRound(w, series.id, 4, 9);
    w.clock.advance(days(30));
    const second = await runRound(w, series.id, 4, 9);
    expect(await w.t.db.select().from(climateDropSignal).where(and(eq(climateDropSignal.roundId, second)))).toEqual([]);
  });
});

describe('the trend, released Themes and the export', () => {
  it('draws a Series a point per Round where each readable cell was shown', async () => {
    const { w, seriesId, first, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    // Under 10 answers a Theme is not shown: no point, never a zero (the Round without the extra colleagues).
    const thin = await twoRounds({ grown: false });
    const thinOwner = await reader(thin.w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const residual = (await seriesTrend(thinOwner.ctx, { seriesId: thin.seriesId })).lines.find(line => line.labels.some(label => label.kind === 'residual'))!;
    expect(residual.points.map(point => point.themes.workload)).toEqual([null, null]);
    const trend = await seriesTrend(owner.ctx, { seriesId });
    expect(trend.rounds.map(entry => entry.roundId)).toEqual([first, second]);
    const total = trend.lines.find(line => line.key === TOTAL_VIEW)!;
    expect(total.points.map(point => point.themes.workload)).toEqual([100, 0]);
    const [before, after] = total.points.map(point => point.enps);
    expect(before!).toBeGreaterThan(after!);
    expect(trend.lines.map(line => line.depth)).toEqual([0, 1, 1, 2, 2, 2]);
    expect(JSON.stringify(trend)).not.toMatch(/admitted|answered/);
  });

  it('gives another area the Theme scores of the cells its reader may read, and nothing more', async () => {
    const { w, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE], { capabilities: [READ, MANAGE] });
    const themes = await releasedThemes(owner.ctx, { roundId: second });
    expect(themes.cells.length).toBe((await releaseKeys(w, second)).size);
    const outsider = await reader(w, [READ], { capabilities: [READ] });
    expect((await releasedThemes(outsider.ctx, { roundId: second })).cells).toEqual([]);
  });

  it('exports what the holder may read, with a status for every hidden value, and records it', async () => {
    const { w, second } = await twoRounds();
    const owner = await reader(w, [READ, MANAGE, EXPORT], { capabilities: [READ, MANAGE] });
    const file = await expectAuditEvent(w.t, { action: 'climate.results.exported', subject: { kind: 'climate_round', id: second } }, () => exportResults(owner.ctx, { roundId: second }));
    const lines = file.content.trim().split('\r\n');
    expect(lines[0]).toBe('view,group,metric,status,value');
    expect(lines).toContain('total,,theme:workload,shown,0');
    expect(lines.some(line => /^total,,enps,shown,-\d+$/.test(line))).toBe(true);
    expect(lines.some(line => line.startsWith('hierarchy,') && line.includes('(other teams)') && line.includes(',theme:workload,shown,0'))).toBe(true);
    // A value not shown is empty with its status, never a zero.
    expect(lines.filter(line => line.includes(',not_enough_answers,')).every(line => line.endsWith(','))).toBe(true);
    // Without the export Permission, or reading nothing, nothing is exported.
    const noExport = await reader(w, [READ], { capabilities: [READ, MANAGE] });
    await expect(exportResults(noExport.ctx, { roundId: second })).rejects.toMatchObject({ code: 'no_permission' });
    const nothing = await reader(w, [READ, EXPORT], { capabilities: [READ] });
    await expect(exportResults(nothing.ctx, { roundId: second })).rejects.toMatchObject({ details: { rule: 'results_not_readable' } });
  });
});
