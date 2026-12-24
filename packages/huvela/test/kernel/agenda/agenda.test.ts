/**
 * The agenda module through its entry points (ADR 0033): registered
 * sources merged with the Organization's items and the `br` statutory calendar, the timing of each
 * item in its Legal Entity's zone, access applied before counting, marks and unmarks, the
 * Responsibility Matrix and who it resolves to, the daily digest per Legal Entity, typed errors and
 * audit events.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import {
  type AgendaItem, type AgendaSourceDefinition, agendaItems, markItem, organizationItems, registerAgendaSource, removeOrganizationItem, responsibilities,
  saveOrganizationItem, setResponsibility, unmarkItem,
} from '../../../server/kernel/agenda';
import { agendaMark } from '../../../server/kernel/agenda/schema';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { inbox } from '../../../server/kernel/inbox';
import { myNotifications } from '../../../server/kernel/notifications';
import { Duration } from '../../../server/kernel/quantities';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as agendaDefaults } from '../../../server/kernel/agenda/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { runDue } from '../../../server/kernel/scheduler';
import { dueWork } from '../../../server/kernel/scheduler/schema';
import { LocalDate, TimeZone, manualClock } from '../../../server/kernel/time';
import { type TestContext, TEST_NOW, accessAdministrator, auditEventsOf, createTestContext, expectAuditEvent, grantFor, linkFor, seen, testLegalEntities } from '../../support';

// Exercise the kernel's pack fallback and source replacement in isolation. The obligations
// register suite exercises the production takeover (ADR 0053); Formalities owns time_off at boot.
vi.mock('../../../server/composition/obligations/register', () => ({ register: () => {} }));
vi.mock('../../../server/composition/time-off/formalities', () => ({ register: () => {} }));

const VIEW = 'huvela.agenda.view';
const MANAGE = 'huvela.agenda.manage';
const d = (text: string) => LocalDate.parse(text);
// `TEST_NOW` is 2026-11-14 12:00 UTC: a Saturday, and the same day in São Paulo.
const WINDOW = { from: d('2026-11-01'), to: d('2026-12-31') };

let clock: ReturnType<typeof manualClock>;
let t: TestContext;
let br: Id;
let br2: Id;
let pt: Id;
let hr: TestContext;
let analyst: TestContext;
let plain: TestContext;
let employee: { personId: Id; relationshipId: Id };
let analystPersonId: Id;

const cleanupSuite: (() => void)[] = [];
afterAll(() => cleanupSuite.forEach(undo => undo()));
const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length > 0) cleanup.pop()!();
});

async function rejects(act: Promise<unknown>, code: string, rule?: string) {
  const error = await act.then(() => null, (failure: unknown) => failure);
  expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
  if (rule) expect((error as HuvelaError).details).toMatchObject({ rule });
}

/** A test source answering the items its test hands it, one family unless told otherwise. */
function source(items: readonly AgendaItem[], options: Partial<Pick<AgendaSourceDefinition, 'code' | 'authoritative' | 'items' | 'families'>> = {}): AgendaSourceDefinition {
  const definition: AgendaSourceDefinition = {
    code: options.code ?? 'agendatest.sample',
    area: 'agendatest',
    families: options.families ?? ['time_off'],
    authoritative: options.authoritative ?? true,
    items: options.items ?? (async (_ctx, query) => ({ status: 'answered', items: items.filter(item => query.legalEntityIds.includes(item.legalEntityId)) })),
  };
  cleanup.push(registerAgendaSource(definition));
  return definition;
}

const item = (key: string, due: string, extra: Partial<AgendaItem> = {}): AgendaItem => ({
  key,
  family: 'time_off',
  kind: 'deadline',
  titleKey: 'huvela.agendatest.items.notice',
  legalEntityId: br,
  due: d(due),
  explanation: { ruleKey: 'huvela.agendatest.rules.notice' },
  completion: 'open',
  link: '/huvela/test',
  dataClass: null,
  ...extra,
});

/** The Grant of a default profile at the Legal Entities, to a user. */
async function grantProfile(user: TestContext, key: string, legalEntityIds: readonly Id[] | null): Promise<void> {
  const admin = await accessAdministrator(t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(entry => entry.key === key)!;
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test Grant of a profile', reason: 'Test' });
}

async function brazilianEntity(name: string, index: number): Promise<Id> {
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR', taxId: cnpjOf(fictionalCnpjRoot(`agenda-${name}`), index), legalName: `${name} Ltda.`, currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return entity.id;
}

beforeAll(async () => {
  cleanupSuite.push(registerDefaults('access', accessDefaults), registerDefaults('agenda', agendaDefaults));
  clock = manualClock(TEST_NOW);
  t = await createTestContext({ permissions: 'all', clock });
  await ensureDefaults(t.ctx);
  br = await brazilianEntity('Alfa', 1);
  br2 = await brazilianEntity('Beta', 2);
  [pt] = await testLegalEntities(t, 1) as [Id];
  employee = t.people.addRelationship({ name: 'Eduarda Empregada', legalEntityId: br, start: d('2024-01-02') });
  const hrPerson = t.people.addRelationship({ name: 'Helena do DP', legalEntityId: br, start: d('2020-01-02') });
  const analystPerson = t.people.addRelationship({ name: 'Paulo da Folha', legalEntityId: br, start: d('2020-01-02') });
  hr = await t.asUser({ id: 'hr', name: 'Helena do DP' }, { permissions: [VIEW, MANAGE] });
  await linkFor(t, hr, hrPerson.personId);
  await grantProfile(hr, 'hr_generalist', [br, br2]);
  analyst = await t.asUser({ id: 'analyst', name: 'Paulo da Folha' }, { permissions: [VIEW] });
  analystPersonId = analystPerson.personId;
  await linkFor(t, analyst, analystPerson.personId);
  await grantProfile(analyst, 'payroll_analyst', [br]);
  plain = await t.asUser({ id: 'plain', name: 'Quem só vê a agenda' }, { permissions: [VIEW] });
  await seen(plain);
});

describe('merging sources', () => {
  it('answers the statutory calendar of a Brazilian Legal Entity with its explanation, in the entity zone', async () => {
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['fgts', 'thirteenth'] });
    const fgts = view.items.filter(entry => entry.family === 'fgts').map(entry => [entry.key, entry.due]);
    // Day 20 of the following month, earlier when it is not a banking day (Monday 20 November 2026 is the Consciência Negra holiday).
    expect(fgts).toContainEqual(['br.fgts_monthly:2026-10', '2026-11-19']);
    const thirteenth = view.items.find(entry => entry.key === 'br.thirteenth_first_instalment:2026');
    expect(thirteenth).toMatchObject({ due: '2026-11-30', statutory: true, authoritative: false, completion: 'open', timing: 'upcoming', restricted: false });
    expect(thirteenth?.explanation).toMatchObject({ citation: expect.stringContaining('4.749'), unconfirmed: expect.any(String) });
    expect(view.sources.find(entry => entry.code === 'br.statutory_calendar')).toMatchObject({ status: 'answered', authoritative: false });
    expect(view.legalEntities.map(entry => entry.id)).toContain(br);
  });

  it('gives the golden dates of the statutory calendar for October 2026 and the 13th salary of 2026 on a São Paulo calendar', async () => {
    const view = await agendaItems(hr.ctx, { from: d('2026-11-01'), to: d('2027-02-28'), legalEntityIds: [br] });
    const due = (key: string) => view.items.find(entry => entry.key === key)?.due;
    // 5th labour day (Monday to Saturday) after October; Monday 2 November is a national holiday.
    expect(due('br.salary_payment:2026-10')).toBe('2026-11-07');
    // Day 15 of November is a Sunday and a holiday: the eSocial events move to the next business day
    // (MOS S-1.3); the EFD-Reinf is still brought forward to the banking day before (unconfirmed).
    expect(due('br.esocial_periodic:2026-10')).toBe('2026-11-16');
    expect(due('br.efd_reinf_monthly:2026-10')).toBe('2026-11-13');
    // Day 20 of November 2026 is the Consciência Negra holiday: brought forward to Thursday the 19th.
    expect(due('br.fgts_monthly:2026-10')).toBe('2026-11-19');
    expect(due('br.contributions_payment:2026-10')).toBe('2026-11-19');
    expect(due('br.dctfweb_filing:2026-10')).toBe('2026-11-30');
    expect(due('br.thirteenth_first_instalment:2026')).toBe('2026-11-30');
    // 20 December 2026 is a Sunday: brought forward to Saturday the 19th, a labour day.
    expect(due('br.thirteenth_second_instalment:2026')).toBe('2026-12-19');
    expect(due('br.income_statement:2027')).toBe('2027-02-26');
    const shifted = view.items.find(entry => entry.key === 'br.fgts_monthly:2026-10')?.explanation;
    expect(shifted).toMatchObject({ shiftedFrom: '2026-11-20', unconfirmed: expect.any(String) });
    expect(view.items.find(entry => entry.key === 'br.salary_payment:2026-10')?.explanation).toMatchObject({ unconfirmed: null, citation: 'CLT, art. 459, § 1º' });
  });

  it('merges a registered source and the Organization items, and counts the timing of each', async () => {
    source([
      item('notice:1', '2026-11-16'),
      item('notice:2', '2026-11-30'),
      item('notice:3', '2026-11-05'),
      item('notice:4', '2026-12-15', { completion: 'done' }),
      item('notice:5', '2026-11-10', { kind: 'milestone' }),
    ]);
    await saveOrganizationItem(hr.ctx, {
      legalEntityId: br,
      title: 'Revisar o regulamento de férias',
      kind: 'task',
      schedule: { kind: 'once', date: d('2026-11-20') },
      activeFrom: d('2026-11-01'),
    });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off', 'organization'] });
    expect(view.items.map(entry => [entry.key.split(':')[0], entry.timing])).toEqual([
      ['notice', 'overdue'],
      ['notice', 'missed'],
      ['notice', 'due_soon'],
      ['organization.' + view.items.find(entry => entry.family === 'organization')!.organizationItemId, 'due_soon'],
      ['notice', 'upcoming'],
      ['notice', 'closed'],
    ].map(([key, timing]) => [key, timing]));
    expect(view.counts).toEqual({ upcoming: 1, due_soon: 2, overdue: 1, missed: 1, closed: 1 });
    expect(view.items.find(entry => entry.key === 'notice:4')).toMatchObject({ markable: false, authoritative: true });
    expect(view.items.find(entry => entry.family === 'organization')).toMatchObject({ authoritative: false, markable: true });
  });

  it('is cut by Legal Entity, family and timing, and refuses a window over thirteen months', async () => {
    source([item('notice:1', '2026-11-16'), item('notice:2', '2026-11-16', { legalEntityId: br2 })]);
    const both = await agendaItems(hr.ctx, { ...WINDOW, families: ['time_off'] });
    expect(both.items.map(entry => entry.legalEntityId).sort()).toEqual([br, br2].sort());
    const one = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br2], families: ['time_off'] });
    expect(one.items.map(entry => entry.key)).toEqual(['notice:2']);
    expect((await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off'], timing: ['overdue'] })).items).toEqual([]);
    await rejects(agendaItems(hr.ctx, { from: d('2026-01-01'), to: d('2027-02-02') }), 'invalid_input');
    await rejects(agendaItems(hr.ctx, { from: d('2026-02-02'), to: d('2026-02-01') }), 'invalid_input');
  });

  it('reports a source that throws as failed and one that cannot answer as not covered, and still lists the others', async () => {
    source([], { code: 'agendatest.broken', families: ['worktime'], items: async () => {
      throw new Error('the source is down');
    } });
    source([], {
      code: 'agendatest.short',
      families: ['occupational_health'],
      items: async () => ({ status: 'not_covered', reasonKey: 'huvela.agendatest.sources.no_data' }),
    });
    source([], {
      code: 'agendatest.partial',
      families: ['benefit_providers'],
      items: async () => ({ status: 'answered', items: [], coveredUntil: d('2026-12-01') }),
    });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br] });
    const report = (code: string) => view.sources.find(entry => entry.code === code);
    expect(report('agendatest.broken')).toMatchObject({ status: 'failed', reasonKey: 'huvela.agenda.sources.failed' });
    expect(report('agendatest.short')).toMatchObject({ status: 'not_covered', reasonKey: 'huvela.agendatest.sources.no_data' });
    expect(report('agendatest.partial')).toMatchObject({ status: 'answered', coveredUntil: '2026-12-01', reasonKey: 'huvela.agenda.sources.covered_until' });
    expect(view.items.some(entry => entry.family === 'fgts')).toBe(true);
  });

  it('survives a source whose query fails in the database, because each source runs in a savepoint', async () => {
    source([], {
      code: 'agendatest.sql',
      families: ['occupational_health'],
      items: async (ctx) => {
        await ctx.tx.execute('select * from "huvela"."agenda_table_that_does_not_exist"' as never);
        return { status: 'answered', items: [] };
      },
    });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br] });
    expect(view.sources.find(entry => entry.code === 'agendatest.sql')).toMatchObject({ status: 'failed' });
    expect(view.items.some(entry => entry.family === 'fgts')).toBe(true);
  });

  it('serves the Legal Entities of another pack without the statutory calendar', async () => {
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [pt] }).catch((error: unknown) => error);
    // The reader has no Grant there, but the calendar is not about a person: the Legal Entity simply has nothing due.
    expect(view).toMatchObject({ items: [] });
  });

  it('replaces a non-authoritative source by an authoritative one for the same family', async () => {
    const view0 = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['fgts'] });
    expect(view0.items.length).toBeGreaterThan(0);
    source([item('br.fgts_monthly:2026-10', '2026-11-19', { family: 'fgts', legalEntityId: br })], { code: 'agendatest.obligations', families: ['fgts'], authoritative: true });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br] });
    expect(view.items.filter(entry => entry.family === 'fgts').map(entry => [entry.key, entry.sourceCode, entry.authoritative])).toEqual([['br.fgts_monthly:2026-10', 'agendatest.obligations', true]]);
    expect(view.sources.find(entry => entry.code === 'br.statutory_calendar')).toMatchObject({ status: 'answered', families: expect.not.arrayContaining(['fgts']) });
  });

  it('refuses a malformed source, a family a source cannot answer, and two sources of the same standing for one family', () => {
    const answer = async () => ({ status: 'answered', items: [] }) as const;
    const base = { area: 'agendatest', authoritative: true, items: answer };
    expect(() => registerAgendaSource({ ...base, code: 'Bad Code', families: ['terminations'] })).toThrow(TypeError);
    expect(() => registerAgendaSource({ ...base, code: 'agendatest.none', families: [] })).toThrow(/no family/);
    expect(() => registerAgendaSource({ ...base, code: 'agendatest.odd', families: ['agendatest.odd' as never] })).toThrow(/is not an Agenda Family a source answers/);
    expect(() => registerAgendaSource({ ...base, code: 'agendatest.own', families: ['organization'] })).toThrow(/is not an Agenda Family a source answers/);
    source([], { code: 'agendatest.first', families: ['terminations'] });
    expect(() => registerAgendaSource({ ...base, code: 'agendatest.second', families: ['terminations'] })).toThrow(/answered by both/);
  });
});

describe('access before counting', () => {
  const personItem = (key: string, due: string, extra: Partial<AgendaItem> = {}) => item(key, due, {
    subject: { kind: 'agendatest_record', id: '00000000-0000-4000-8000-0000000000aa' as Id, personId: employee.personId, relationshipId: employee.relationshipId },
    dataClass: 'employment',
    ...extra,
  });

  it('shows an item about a person whole to a reader with the capability and the class, and as restricted to one without', async () => {
    source([
      personItem('vacation:1', '2026-11-17'),
      personItem('benefit:1', '2026-11-18', { dataClass: 'health_clinical' }),
      item('plain:1', '2026-11-19'),
    ]);
    const asHr = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off'] });
    expect(asHr.items.map(entry => [entry.key, entry.restricted])).toEqual([['vacation:1', false], ['plain:1', false]]);
    expect(asHr.items[0]).toMatchObject({ titleKey: 'huvela.agendatest.items.notice', link: '/huvela/test' });
    expect(asHr.counts.due_soon).toBe(2);

    const asPlain = await agendaItems(plain.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off'] });
    expect(asPlain.items.map(entry => [entry.key, entry.restricted])).toEqual([['vacation:1', true], ['plain:1', false]]);
    expect(asPlain.items[0]).toMatchObject({ titleKey: 'huvela.agenda.items.restricted', params: {}, link: null, explanation: null, due: '2026-11-17', legalEntityId: br });
    // The restricted item is still counted, with its date: the reader learns that something is due, not what.
    expect(asPlain.counts.due_soon).toBe(2);
  });

  it('omits an item whose class the reader may never see, from the list and the counts', async () => {
    source([personItem('benefit:1', '2026-11-18', { dataClass: 'health_clinical' }), item('plain:1', '2026-11-19')]);
    for (const reader of [hr, plain]) {
      const view = await agendaItems(reader.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off'] });
      expect(view.items.map(entry => entry.key)).toEqual(['plain:1']);
      expect(view.counts.due_soon).toBe(1);
    }
  });

  it('shows what a Grant carrying the class opens, nothing for one that carries a lower class, and nothing outside its Legal Entities', async () => {
    source([personItem('vacation:1', '2026-11-17')]);
    const narrow = await t.asUser({ id: 'narrow', name: 'Narrow' }, { permissions: [VIEW] });
    await grantFor(t, narrow, { capabilities: [VIEW], dataClasses: ['directory'], legalEntityIds: [br] });
    const wide = await t.asUser({ id: 'wide', name: 'Wide' }, { permissions: [VIEW] });
    await grantFor(t, wide, { capabilities: [VIEW], dataClasses: ['directory', 'employment'], legalEntityIds: [br] });
    const elsewhere = await t.asUser({ id: 'elsewhere', name: 'Elsewhere' }, { permissions: [VIEW] });
    await grantFor(t, elsewhere, { capabilities: [VIEW], dataClasses: ['directory', 'employment'], legalEntityIds: [br2] });
    const restricted = async (reader: TestContext) => (await agendaItems(reader.ctx, { ...WINDOW, legalEntityIds: [br], families: ['time_off'] })).items[0]?.restricted;
    expect(await restricted(narrow)).toBe(true);
    expect(await restricted(wide)).toBe(false);
    expect(await restricted(elsewhere)).toBe(true);
  });

  it('needs the Host Permission to read at all', async () => {
    const nobody = await t.asUser({ id: 'nobody', name: 'Nobody' }, { permissions: [] });
    await rejects(agendaItems(nobody.ctx, WINDOW), 'no_permission');
  });

  it('does not let a restricted item be marked', async () => {
    source([personItem('vacation:1', '2026-11-17')], { authoritative: false });
    await rejects(markItem(hr.ctx, { legalEntityId: br, family: 'time_off', key: 'vacation:1', due: d('2026-11-17'), completion: 'waived', note: 'Não se aplica.' }), 'domain_rule_violated', 'agenda.owner_completes');
  });
});

describe('marks', () => {
  const statutory = { get legalEntityId() {
    return br;
  }, family: 'fgts', key: 'br.fgts_monthly:2026-10', due: d('2026-11-19') } as const;
  /** The EFD-Reinf of October: day 15 of November, a Sunday and a holiday, brought forward to Friday the 13th. */
  const REINF = () => ({ legalEntityId: br, family: 'taxes', key: 'br.efd_reinf_monthly:2026-10', due: d('2026-11-13') });

  it('marks an item of the statutory calendar done with a note, then shows it closed with who marked it', async () => {
    const mark = await expectAuditEvent(t, { action: 'agenda.mark.recorded', subject: { kind: 'agenda_mark' } }, () =>
      markItem(hr.ctx, { ...statutory, completion: 'done', evidence: { kind: 'note' }, note: ' Guia paga em 18/11. ' }));
    expect(mark).toMatchObject({ completion: 'done', note: 'Guia paga em 18/11.', markedBy: 'hr', itemKey: statutory.key, version: 1 });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['fgts'] });
    const found = view.items.find(entry => entry.key === statutory.key);
    expect(found).toMatchObject({ completion: 'done', timing: 'closed', mark: { id: mark.id, markedBy: 'hr' } });
  });

  it('waives an item with a reason and refuses a waiver without one', async () => {
    const dctfweb = { ...statutory, family: 'taxes', key: 'br.dctfweb_filing:2026-10', due: d('2026-11-30') };
    await rejects(markItem(hr.ctx, { ...dctfweb, completion: 'waived' }), 'invalid_input');
    await markItem(hr.ctx, { ...dctfweb, completion: 'waived', note: 'Sem movimento no mês.' });
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['taxes'] });
    expect(view.items.find(entry => entry.key === 'br.dctfweb_filing:2026-10')).toMatchObject({ completion: 'waived', timing: 'closed', mark: { note: 'Sem movimento no mês.' } });
  });

  it('refuses done without a note or a link, a bad link, a second mark and an unknown item', async () => {
    const reinf = REINF();
    await rejects(markItem(hr.ctx, { ...reinf, completion: 'done' }), 'invalid_input');
    await rejects(markItem(hr.ctx, { ...reinf, completion: 'done', evidence: { kind: 'note' } }), 'invalid_input');
    await rejects(markItem(hr.ctx, { ...reinf, completion: 'done', evidence: { kind: 'link', url: 'javascript:alert(1)', label: 'x' } }), 'invalid_input');
    await markItem(hr.ctx, { ...reinf, completion: 'done', evidence: { kind: 'link', url: 'https://example.org/recibo/1', label: 'Recibo' } });
    await rejects(markItem(hr.ctx, { ...reinf, completion: 'done', note: 'De novo' }), 'domain_rule_violated', 'agenda.already_marked');
    await rejects(markItem(hr.ctx, { ...reinf, key: 'br.nothing:2026-10', completion: 'done', note: 'x' }), 'not_found');
  });

  it('removes a mark with a reason, keeps the row, and lets the item be marked again', async () => {
    const reinf = REINF();
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['taxes'] });
    const mark = view.items.find(entry => entry.key === reinf.key)!.mark!;
    await rejects(unmarkItem(hr.ctx, { markId: mark.id, reason: ' ' }, { expectedVersion: mark.version }), 'invalid_input');
    await rejects(unmarkItem(hr.ctx, { markId: mark.id, reason: 'Marcado por engano' }, { expectedVersion: mark.version + 1 }), 'version_conflict');
    const removed = await expectAuditEvent(t, { action: 'agenda.mark.removed', subject: { kind: 'agenda_mark', id: mark.id } }, () =>
      unmarkItem(hr.ctx, { markId: mark.id, reason: 'Marcado por engano' }, { expectedVersion: mark.version }));
    expect(removed.removedAt).not.toBeNull();
    const [row] = await t.db.select().from(agendaMark).where(and(eq(agendaMark.organizationId, t.organization.id), eq(agendaMark.id, mark.id)));
    expect(row).toMatchObject({ removalReason: 'Marcado por engano', removedBy: 'hr' });
    await rejects(unmarkItem(hr.ctx, { markId: mark.id, reason: 'Outra vez' }, { expectedVersion: removed.version }), 'domain_rule_violated', 'agenda.mark_removed');
    const after = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['taxes'] });
    expect(after.items.find(entry => entry.key === reinf.key)).toMatchObject({ completion: 'open', mark: null });
    await markItem(hr.ctx, { ...reinf, completion: 'done', note: 'Enviado depois' });
    await rejects(unmarkItem(hr.ctx, { markId: '00000000-0000-4000-8000-000000000bad' as Id, reason: 'x' }, { expectedVersion: 1 }), 'not_found');
  });

  it('refuses to mark an item an authoritative source owns, and shows old marks as history when the keys match', async () => {
    const key = 'br.fgts_monthly:2026-10';
    const before = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['fgts'] });
    expect(before.items.find(entry => entry.key === key)).toMatchObject({ mark: { completion: 'done' }, history: null });
    source([item(key, '2026-11-19', { family: 'fgts' })], { code: 'agendatest.obligations2', families: ['fgts'], authoritative: true });
    await rejects(markItem(hr.ctx, { ...statutory, completion: 'done', note: 'x' }), 'domain_rule_violated', 'agenda.owner_completes');
    const after = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['fgts'] });
    expect(after.items.find(entry => entry.key === key)).toMatchObject({ completion: 'open', mark: null, history: { completion: 'done', note: 'Guia paga em 18/11.' } });
  });

  it('follows the item key when its due date moves', async () => {
    let due = '2026-11-25';
    source([], {
      code: 'agendatest.moving',
      families: ['benefit_providers'],
      authoritative: false,
      items: async () => ({ status: 'answered', items: [item('moving:1', due, { family: 'benefit_providers' })] }),
    });
    await markItem(hr.ctx, { legalEntityId: br, family: 'benefit_providers', key: 'moving:1', due: d(due), completion: 'done', note: 'Feito' });
    due = '2026-12-02';
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['benefit_providers'] });
    expect(view.items[0]).toMatchObject({ due: '2026-12-02', completion: 'done', timing: 'closed' });
  });
});

describe('Organization items', () => {
  const fifthBusinessDay = { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' } as const;

  it('recurs every month by a rule on the entity calendar, and is read only inside its active range', async () => {
    const saved = await expectAuditEvent(t, { action: 'agenda.organization_item.created', subject: { kind: 'agenda_organization_item' } }, () =>
      saveOrganizationItem(hr.ctx, {
        legalEntityId: br,
        title: 'Enviar os insumos da folha',
        family: 'payroll',
        kind: 'recurring_event',
        schedule: { kind: 'monthly', rule: fifthBusinessDay },
        responsible: { kind: 'external', name: 'Escritório Andrade' },
        activeFrom: d('2026-10-01'),
        activeTo: d('2026-11-30'),
      }));
    expect(saved).toMatchObject({ state: 'active', version: 1, family: 'payroll' });
    const view = await agendaItems(hr.ctx, { from: d('2026-09-01'), to: d('2027-01-31'), legalEntityIds: [br], families: ['payroll'] });
    const ours = view.items.filter(entry => entry.organizationItemId === saved.id);
    // Labour days are Monday to Saturday: the 5th labour day of October 2026 is Tuesday the 6th; of November, after the
    // Finados holiday on Monday the 2nd, Saturday the 7th.
    expect(ours.map(entry => [entry.key.split(':')[1], entry.due])).toEqual([['2026-10', '2026-10-06'], ['2026-11', '2026-11-07']]);
    expect(ours[0]).toMatchObject({ titleKey: 'huvela.agenda.items.organization_item', params: { title: 'Enviar os insumos da folha' }, authoritative: false, markable: true });
    expect(ours[0]?.responsible).toMatchObject({ holder: { kind: 'external' }, nobodyInHuvela: true });
  });

  it('repeats once a year in its month, and a one-off item falls on its date', async () => {
    const yearly = await saveOrganizationItem(hr.ctx, {
      legalEntityId: br,
      title: 'Programar as férias coletivas',
      kind: 'deadline',
      schedule: { kind: 'yearly', month: 12, rule: { kind: 'day_of_month', day: 10, months: 0, dayKind: 'labour', shift: 'earlier' } },
      activeFrom: d('2026-01-01'),
    });
    const view = await agendaItems(hr.ctx, { from: d('2026-11-15'), to: d('2027-12-14'), legalEntityIds: [br], families: ['organization'] });
    expect(view.items.filter(entry => entry.organizationItemId === yearly.id).map(entry => entry.due)).toEqual(['2026-12-10', '2027-12-10']);
  });

  it('changes an item with its version, removes it keeping the row, and refuses what the rules refuse', async () => {
    const created = await saveOrganizationItem(hr.ctx, {
      legalEntityId: br, title: 'Conferir o ponto', kind: 'task', schedule: { kind: 'once', date: d('2026-11-24') }, activeFrom: d('2026-11-01'),
    });
    const changed = await expectAuditEvent(t, { action: 'agenda.organization_item.changed', subject: { kind: 'agenda_organization_item', id: created.id } }, () =>
      saveOrganizationItem(hr.ctx, { id: created.id, legalEntityId: br, title: 'Conferir o ponto de novembro', kind: 'task', schedule: { kind: 'once', date: d('2026-11-25') }, activeFrom: d('2026-11-01') }, { expectedVersion: 1 }));
    expect(changed).toMatchObject({ version: 2, title: 'Conferir o ponto de novembro' });
    await rejects(saveOrganizationItem(hr.ctx, { id: created.id, legalEntityId: br, title: 'X', kind: 'task', schedule: { kind: 'once', date: d('2026-11-25') }, activeFrom: d('2026-11-01') }, { expectedVersion: 1 }), 'version_conflict');

    const bad = { legalEntityId: br, kind: 'task', schedule: { kind: 'once', date: d('2026-11-24') }, activeFrom: d('2026-11-01') } as const;
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: '  ' }), 'invalid_input');
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: 'x', family: 'nonexistent' }), 'invalid_input');
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: 'x', activeTo: d('2026-10-01') }), 'invalid_input');
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: 'x', activeTo: d('2026-11-10') }), 'invalid_input');
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: 'x', responsible: { kind: 'profile', profile: ' ' } }), 'invalid_input');
    await rejects(saveOrganizationItem(hr.ctx, { ...bad, title: 'x', schedule: { kind: 'yearly', month: 13, rule: fifthBusinessDay } }), 'invalid_input');

    const removed = await expectAuditEvent(t, { action: 'agenda.organization_item.removed', subject: { kind: 'agenda_organization_item', id: created.id } }, () =>
      removeOrganizationItem(hr.ctx, { id: created.id, reason: 'Passou a ser feito pelo sistema' }, { expectedVersion: 2 }));
    expect(removed.state).toBe('removed');
    expect((await organizationItems(hr.ctx, { legalEntityId: br })).map(entry => entry.id)).not.toContain(created.id);
    expect((await organizationItems(hr.ctx, { legalEntityId: br, includeRemoved: true })).map(entry => entry.id)).toContain(created.id);
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br], families: ['organization'] });
    expect(view.items.some(entry => entry.organizationItemId === created.id)).toBe(false);
    await rejects(saveOrganizationItem(hr.ctx, { id: created.id, legalEntityId: br, title: 'Voltou', kind: 'task', schedule: { kind: 'once', date: d('2026-11-25') }, activeFrom: d('2026-11-01') }, { expectedVersion: 3 }), 'domain_rule_violated', 'agenda.item_removed');
  });
});

describe('the Responsibility Matrix', () => {
  it('lists every family with an empty cell until someone is set, and sets a Person, a profile, an external party and nobody', async () => {
    const empty = await responsibilities(hr.ctx, { legalEntityId: br2 });
    expect(empty.rows.every(row => row.holder === null && row.version === 0)).toBe(true);
    expect(empty.rows.map(row => row.family)).toEqual(expect.arrayContaining(['payroll', 'fgts', 'taxes', 'organization']));

    const person = analystPersonId;
    await expectAuditEvent(t, { action: 'agenda.responsibility.created', subject: { kind: 'agenda_responsibility' } }, () =>
      setResponsibility(hr.ctx, { legalEntityId: br2, family: 'payroll', from: d('2026-01-01'), holder: { kind: 'person', personId: person }, reason: 'Matriz inicial' }, { expectedVersion: 0 }));
    await setResponsibility(hr.ctx, { legalEntityId: br2, family: 'fgts', from: d('2026-01-01'), holder: { kind: 'profile', profile: 'payroll_analyst' } }, { expectedVersion: 0 });
    await setResponsibility(hr.ctx, { legalEntityId: br2, family: 'taxes', from: d('2026-01-01'), holder: { kind: 'external', name: ' Escritório Andrade ' } }, { expectedVersion: 0 });
    const view = await setResponsibility(hr.ctx, { legalEntityId: br2, family: 'esocial', from: d('2026-01-01'), holder: { kind: 'nobody' } }, { expectedVersion: 0 });
    const row = (family: string) => view.rows.find(entry => entry.family === family)!;
    expect(row('payroll')).toMatchObject({ holder: { kind: 'person', personId: person }, personName: 'Paulo da Folha', version: 1, from: '2026-01-01' });
    expect(row('fgts').holder).toEqual({ kind: 'profile', profile: 'payroll_analyst' });
    expect(row('taxes').holder).toEqual({ kind: 'external', name: 'Escritório Andrade' });
    expect(row('esocial').holder).toEqual({ kind: 'nobody' });
    expect(row('thirteenth').holder).toBeNull();
  });

  it('keeps the holder as a Timeline: a later change shows as next, and a correction needs the cell version', async () => {
    await setResponsibility(hr.ctx, { legalEntityId: br2, family: 'payroll', from: d('2026-12-01'), holder: { kind: 'profile', profile: 'hr_generalist' }, reason: 'Férias da analista' }, { expectedVersion: 1 });
    const view = await responsibilities(hr.ctx, { legalEntityId: br2 });
    expect(view.rows.find(entry => entry.family === 'payroll')).toMatchObject({ holder: { kind: 'person' }, next: { holder: { kind: 'profile', profile: 'hr_generalist' }, from: '2026-12-01' }, version: 2 });
    const later = await responsibilities(hr.ctx, { legalEntityId: br2, on: d('2026-12-05') });
    expect(later.rows.find(entry => entry.family === 'payroll')).toMatchObject({ holder: { kind: 'profile', profile: 'hr_generalist' }, next: null });
    await rejects(setResponsibility(hr.ctx, { legalEntityId: br2, family: 'payroll', from: d('2026-12-10'), holder: { kind: 'nobody' } }, { expectedVersion: 1 }), 'version_conflict');
  });

  it('refuses what is malformed or unknown', async () => {
    const base = { legalEntityId: br2, from: d('2026-01-01') } as const;
    await rejects(setResponsibility(hr.ctx, { ...base, family: 'nonexistent', holder: { kind: 'nobody' } }, { expectedVersion: 0 }), 'invalid_input');
    await rejects(setResponsibility(hr.ctx, { ...base, family: 'learning', holder: { kind: 'external', name: ' ' } }, { expectedVersion: 0 }), 'invalid_input');
    await rejects(setResponsibility(hr.ctx, { ...base, family: 'payroll', holder: { kind: 'profile', profile: '' } }, { expectedVersion: 0 }), 'invalid_input');
  });

  it('puts a family with items and nobody in Huvela to answer for it on the unassigned list, and filters by responsible', async () => {
    const view = await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br2], families: ['payroll', 'fgts', 'taxes', 'esocial', 'thirteenth'] });
    const unassigned = view.unassigned.map(entry => [entry.legalEntityId, entry.family]);
    // "Nobody" and an empty cell are warnings; an external party shows as "nobody in Huvela" but was a choice, not a gap.
    expect(unassigned).toEqual(expect.arrayContaining([[br2, 'esocial'], [br2, 'thirteenth']]));
    expect(unassigned).not.toContainEqual([br2, 'taxes']);
    expect(unassigned).not.toContainEqual([br2, 'fgts']);
    expect(unassigned).not.toContainEqual([br2, 'payroll']);

    const byToken = async (responsible: string) => (await agendaItems(hr.ctx, { ...WINDOW, legalEntityIds: [br2], families: ['taxes', 'esocial', 'fgts'], responsible: responsible as never })).items.map(entry => entry.family);
    expect(new Set(await byToken('external'))).toEqual(new Set(['taxes']));
    expect(new Set(await byToken('unassigned'))).toEqual(new Set(['esocial']));
    expect(new Set(await byToken('profile:payroll_analyst'))).toEqual(new Set(['fgts']));
  });

  it('answers "mine" for the holders of a profile at the Legal Entity and for a named Person, and for nobody else', async () => {
    const mine = async (reader: TestContext) => new Set((await agendaItems(reader.ctx, { ...WINDOW, legalEntityIds: [br2], families: ['fgts', 'payroll'], responsible: 'me' })).items.map(entry => entry.family));
    // The analyst's Grant covers `br` only; the HR generalist's covers `br2`, and holds `payroll` from 1 December.
    expect(await mine(analyst)).toEqual(new Set(['payroll']));
    expect(await mine(plain)).toEqual(new Set());
  });
});

describe('the daily digest', () => {
  it('is scheduled per Legal Entity at seven in its zone when a holder who can be told is set, and only then', async () => {
    const rows = await digestRows();
    const keys = rows.map(row => row.idempotencyKey).sort();
    expect(keys).toEqual([`digest:${br}`, `digest:${br2}`].sort());
    const ofEntity = rows.find(row => row.idempotencyKey === `digest:${br2}`)!;
    // 07:00 on 15 November in São Paulo (UTC-3).
    expect(new Date(ofEntity.dueAt).toISOString()).toBe('2026-11-15T10:00:00.000Z');
    expect(rows.some(row => row.idempotencyKey === `digest:${pt}`)).toBe(false);
  });

  it('tells each responsible person once what is due soon and overdue, and the statutory overdue once, then schedules the next morning', async () => {
    source([
      item('digest:1', '2026-11-20', { family: 'terminations' }),
      item('digest:2', '2026-11-05', { family: 'terminations', statutory: true }),
    ], { code: 'agendatest.digest', families: ['terminations'] });
    // A family only the test source declares is known while its source is registered.
    await setResponsibility(hr.ctx, { legalEntityId: br, family: 'terminations', from: d('2026-01-01'), holder: { kind: 'profile', profile: 'payroll_analyst' } }, { expectedVersion: 0 });
    clock.advance(Duration.hours(24));
    expect(await runDue(t.ctx, {})).toMatchObject({ ran: expect.any(Number) });
    const notices = (await myNotifications(analyst.ctx, {})).items.filter(entry => entry.type.startsWith('agenda.'));
    const digest = notices.filter(entry => entry.type === 'agenda.digest');
    // One per Legal Entity: the analyst answers for the test family at Alfa through the profile, and by name for Beta's payroll.
    expect(digest).toHaveLength(2);
    expect(digest[0]).toMatchObject({ link: expect.stringContaining('/huvela/agenda') });
    const overdue = notices.filter(entry => entry.type === 'agenda.statutory_overdue').length;
    expect(overdue).toBeGreaterThanOrEqual(1);
    clock.advance(Duration.hours(1));
    await runDue(t.ctx, {});
    const again = (await myNotifications(analyst.ctx, {})).items;
    expect(again.filter(entry => entry.type === 'agenda.statutory_overdue')).toHaveLength(overdue);
    expect(again.filter(entry => entry.type === 'agenda.digest')).toHaveLength(2);
    expect((await myNotifications(plain.ctx, {})).items.filter(entry => entry.type.startsWith('agenda.'))).toEqual([]);

    // The same items wait in the analyst's Inbox, and in nobody else's.
    const waiting = (await inbox(analyst.ctx, {})).items.filter(entry => entry.id.startsWith('agenda.due_items:'));
    expect(waiting.map(entry => [entry.dueOn, entry.due])).toEqual(expect.arrayContaining([['2026-11-05', 'overdue'], ['2026-11-20', 'dated']]));
    expect((await inbox(plain.ctx, {})).items.filter(entry => entry.id.startsWith('agenda.due_items:'))).toEqual([]);
    expect((await digestRows()).filter(row => row.status === 'scheduled').map(row => row.idempotencyKey).sort()).toEqual([`digest:${br}`, `digest:${br2}`].sort());
  });
});

describe('audit', () => {
  it('records an event for every command', async () => {
    const actions = new Set((await auditEventsOf(t)).map(event => event.action));
    for (const action of [
      'agenda.mark.recorded', 'agenda.mark.removed', 'agenda.organization_item.created', 'agenda.organization_item.changed',
      'agenda.organization_item.removed', 'agenda.responsibility.created', 'agenda.responsibility.changed',
    ]) expect(actions, action).toContain(action);
  });
});

const digestRows = () => t.db.select().from(dueWork).where(and(eq(dueWork.organizationId, t.organization.id), eq(dueWork.kind, 'agenda.digest')));
