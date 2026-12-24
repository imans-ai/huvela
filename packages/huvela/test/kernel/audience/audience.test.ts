/**
 * The `audience` kernel module through its entry point (ADR 0140): definitions and versions (an
 * edit adds a version and never retargets a stored one), the SQL condition and the in-memory
 * answers agreeing, the snapshot on a date, explanations, forbidden criteria, preview suppression
 * and names only inside the author's Grant population, Named Audiences, typed errors, audit events,
 * the merge re-pointing, the demo seed, the migration and the routes' access cases.
 */
import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import {
  archiveNamedAudience, audienceMatches, audienceWhere, defineAudience, describeAudience, explainAudience, namedAudiences, previewAudience,
  saveNamedAudience, searchAudiencePeople, snapshotAudience,
} from '../../../server/kernel/audience';
import { demo } from '../../../server/kernel/audience/demo';
import { audienceVersion } from '../../../server/kernel/audience/schema';
import { defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, newId } from '../../../server/kernel/ids';
import { mergeRepoints } from '../../../server/kernel/people-port';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { LocalDate } from '../../../server/kernel/time';
import namedRoute from '../../../server/api/huvela/ui/audience/named.get';
import createNamedRoute from '../../../server/api/huvela/ui/audience/named.post';
import updateNamedRoute from '../../../server/api/huvela/ui/audience/named/[id].patch';
import previewRoute from '../../../server/api/huvela/ui/audience/preview.post';
import versionRoute from '../../../server/api/huvela/ui/audience/versions/[id].get';
import {
  type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, expectImmutable, grantFor, recordTestAuditEvent, testLegalEntities,
} from '../../support';

const day = (text: string) => LocalDate.parse(text);
const ON = day('2026-11-14');
const MANAUS = newId();
const SAO_PAULO = newId();

/** A stand-in table of Person ids, to run the SQL condition over. */
const subject = pgTable('audience_test_subject', { personId: uuid('person_id') });

/**
 * A small workforce on the fake people port: Ana and Caio at Manaus (Caio an intern), Bia heading
 * people at São Paulo, Dora with an ended Manaus relationship and a current São Paulo one, and Eva
 * who starts at Manaus after the date.
 */
async function world(t: TestContext) {
  const [first, second] = await testLegalEntities(t, 2);
  const add = (name: string, input: Partial<Parameters<TestContext['people']['addRelationship']>[0]> = {}) =>
    t.people.addRelationship({ name, legalEntityId: first!, start: day('2022-03-01'), establishmentId: MANAUS, ...input });
  const ana = add('Ana Prado');
  const bia = add('Bia Torres', { establishmentId: SAO_PAULO });
  const caio = add('Caio Lins', { kind: 'intern', legalEntityId: second! });
  const dora = add('Dora Melo', { end: day('2026-06-30') });
  const doraNow = add('Dora Melo', { personId: dora.personId, establishmentId: SAO_PAULO, start: day('2026-07-01') });
  const eva = add('Eva Reis', { start: day('2026-12-01') });
  const ivo = add('Ivo Sá', { establishmentId: SAO_PAULO, managerId: bia.relationshipId });
  return { first: first!, second: second!, ana, bia, caio, dora, doraNow, eva, ivo };
}

/** The Person ids among `ids` the SQL condition admits. */
async function admitted(t: TestContext, version: Id, ids: readonly Id[], on = ON): Promise<Id[]> {
  const ask = defineQuery('test.audienceWhere103', async (ctx) => {
    const condition = await audienceWhere(ctx, { version, on, column: subject.personId });
    const values = sql.join(ids.map(id => sql`(${id}::uuid)`), sql`, `);
    const result = await ctx.tx.execute(sql`select "person_id" from (values ${values}) as "audience_test_subject"("person_id") where ${condition}`);
    const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { person_id: Id }[];
    return rows.map(row => row.person_id).sort();
  });
  return ask(t.ctx, {});
}

const sorted = (...ids: Id[]) => [...ids].sort();

describe('defining an Audience', () => {
  it('creates an Audience with its first version, and records both', async () => {
    const t = await createTestContext();
    const ref = await expectAuditEvent(t, {
      action: 'audience.version.defined',
      subject: { kind: 'audience' },
      changed: [{ field: 'audience_version.number', to: 1 }],
    }, () => defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, owner: 'intranet' }));
    expect(ref).toMatchObject({ number: 1 });
    expect(ref.hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await auditEventsOf(t)).map(event => event.action)).toEqual(['audience.audience.created', 'audience.version.defined']);
  });

  it('adds a version on an edit and never retargets the one a consumer stored', async () => {
    const t = await createTestContext();
    const w = await world(t);
    const first = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] } });
    const second = await defineAudience(t.ctx, { audienceId: first.audienceId, definition: { groups: [[{ kind: 'establishment', values: [SAO_PAULO] }]] } });
    expect(second).toMatchObject({ audienceId: first.audienceId, number: 2 });
    expect(second.version).not.toBe(first.version);
    expect(await snapshotAudience(t.ctx, { version: first.version, on: ON })).toEqual(sorted(w.ana.personId, w.caio.personId));
    expect(await snapshotAudience(t.ctx, { version: second.version, on: ON })).toEqual(sorted(w.bia.personId, w.dora.personId, w.ivo.personId));
    expect((await describeAudience(t.ctx, { version: first.version })).superseded).toBe(true);
    await expectImmutable(t, audienceVersion);
  });

  it('checks the version of the Audience it edits', async () => {
    const t = await createTestContext();
    const first = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'manages_people' }]] } });
    await expect(defineAudience(t.ctx, { audienceId: first.audienceId, definition: { groups: [[]] } }, { expectedVersion: 7 }))
      .rejects.toMatchObject({ code: 'version_conflict' });
    await expect(defineAudience(t.ctx, { audienceId: newId(), definition: { groups: [[]] } })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses forbidden criteria with no override, unknown ones, unknown Persons and a definition that addresses nobody', async () => {
    const t = await createTestContext();
    await expect(defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }, { kind: 'sex', values: ['f'] }]] } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.audience.errors.forbidden_criterion', details: { issues: [{ path: ['groups', '0', '1'] }] } });
    for (const kind of ['nationality', 'union_member', 'custom_field_shoe_size', 'health_condition', 'salary', 'age']) {
      await expect(defineAudience(t.ctx, { definition: { groups: [[]], exclusions: { groups: [[{ kind, values: ['x'] }]] } } }))
        .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'forbidden_criterion', issues: [{ path: ['exclusions', 'groups', '0', '0'] }] } });
    }
    await expect(defineAudience(t.ctx, { definition: { groups: [[{ kind: 'favourite_colour', values: ['blue'] }]] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.unknown_criterion' });
    await expect(defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [] }]] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.invalid_criterion' });
    await expect(defineAudience(t.ctx, { definition: {} })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.empty_audience' });
    await expect(defineAudience(t.ctx, { definition: { groups: [], persons: [newId()] } }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.unknown_person' });
    await expect(defineAudience(t.ctx, { definition: { groups: [[]], extra: true } })).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('evaluating a version on a date', () => {
  it('gives the same members in SQL, by matches and in the snapshot, with groups, listed Persons and exclusions', async () => {
    const t = await createTestContext();
    const w = await world(t);
    const everyone = [w.ana, w.bia, w.caio, w.dora, w.eva, w.ivo].map(item => item.personId);
    const cases: { definition: unknown; on: LocalDate; members: Id[] }[] = [
      { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, on: ON, members: sorted(w.ana.personId, w.caio.personId) },
      { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, on: day('2026-06-30'), members: sorted(w.ana.personId, w.caio.personId, w.dora.personId) },
      { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, on: day('2026-12-01'), members: sorted(w.ana.personId, w.caio.personId, w.eva.personId) },
      {
        definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }], [{ kind: 'manages_people' }]], exclusions: { groups: [[{ kind: 'relationship_kind', values: ['intern'] }]] } },
        on: ON,
        members: sorted(w.ana.personId, w.bia.personId),
      },
      { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]], persons: [w.dora.personId, w.eva.personId], exclusions: { persons: [w.ana.personId] } }, on: ON, members: sorted(w.caio.personId, w.dora.personId) },
      { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }, { kind: 'manages_people' }]] }, on: ON, members: [] },
      { definition: { groups: [[]] }, on: ON, members: sorted(w.ana.personId, w.bia.personId, w.caio.personId, w.dora.personId, w.ivo.personId) },
    ];
    for (const item of cases) {
      const { version } = await defineAudience(t.ctx, { definition: item.definition });
      const label = `${JSON.stringify(item.definition)} on ${item.on}`;
      expect(await snapshotAudience(t.ctx, { version, on: item.on }), label).toEqual(item.members);
      const sqlMembers = await admitted(t, version, everyone, item.on);
      expect(sqlMembers.filter(id => everyone.includes(id)), label).toEqual(item.members);
      for (const personId of everyone) expect(await audienceMatches(t.ctx, { version, on: item.on, personId }), label).toBe(item.members.includes(personId));
    }
  });

  it('answers for a relationship through that relationship only, its Person not excluded', async () => {
    const t = await createTestContext();
    const w = await world(t);
    const { version } = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [SAO_PAULO] }]] } });
    expect(await audienceMatches(t.ctx, { version, on: ON, relationshipId: w.doraNow.relationshipId })).toBe(true);
    expect(await audienceMatches(t.ctx, { version, on: ON, relationshipId: w.dora.relationshipId })).toBe(false);
    expect(await audienceMatches(t.ctx, { version, on: day('2026-06-30'), relationshipId: w.dora.relationshipId })).toBe(false);
    expect(await audienceMatches(t.ctx, { version, on: ON, relationshipId: w.bia.relationshipId })).toBe(true);
  });

  it('explains which group and criteria matched, what excluded a Person, and a Person with no relationship', async () => {
    const t = await createTestContext();
    const w = await world(t);
    const definition = {
      groups: [[{ kind: 'establishment', values: [SAO_PAULO] }], [{ kind: 'establishment', values: [MANAUS] }, { kind: 'relationship_kind', values: ['employee'] }]],
      exclusions: { groups: [[{ kind: 'relationship_kind', values: ['intern'] }]] },
    };
    const { version } = await defineAudience(t.ctx, { definition });
    const ana = await explainAudience(t.ctx, { version, personId: w.ana.personId, on: ON });
    expect(ana).toMatchObject({ matches: true, reason: 'member', listed: false, excluded: [], through: [w.ana.relationshipId] });
    expect(ana.included).toEqual([{ relationshipId: w.ana.relationshipId, group: 1, criteria: definition.groups[1] }]);
    const caio = await explainAudience(t.ctx, { version, personId: w.caio.personId, on: ON });
    expect(caio).toMatchObject({ matches: false, reason: 'excluded', excluded: [{ by: 'group', group: 0, relationshipId: w.caio.relationshipId }] });
    expect(await explainAudience(t.ctx, { version, personId: w.eva.personId, on: ON })).toMatchObject({ matches: false, reason: 'no_relationship' });
    expect((await explainAudience(t.ctx, { version, personId: w.eva.personId })).on).toBe(ON);
  });

  it('answers a typed not_found for a version of another Organization', async () => {
    const t = await createTestContext();
    const { version } = await defineAudience(t.ctx, { definition: { groups: [[]] } });
    const other = await t.otherOrganization();
    await expect(snapshotAudience(other.ctx, { version, on: ON })).rejects.toMatchObject({ code: 'not_found' });
    await expect(admitted(other, version, [newId()])).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the preview', () => {
  /** Seven people in the first Legal Entity, six in the second, two in a third. */
  async function crowd(t: TestContext) {
    const [first, second, third] = await testLegalEntities(t, 3);
    const add = (legalEntityId: Id, count: number, prefix: string) => Array.from({ length: count }, (_, index) =>
      t.people.addRelationship({ name: `${prefix} ${String.fromCharCode(65 + index)}`, legalEntityId, start: day('2023-01-02'), establishmentId: MANAUS }));
    return { first: first!, second: second!, third: third!, firsts: add(first!, 7, 'Alfa'), seconds: add(second!, 6, 'Beta'), thirds: add(third!, 2, 'Gama') };
  }

  it('shows the total and hides cells under five, with the complementary cell', async () => {
    const t = await createTestContext({ permissions: ['huvela.audiences.use'] });
    const c = await crowd(t);
    const preview = await previewAudience(t.ctx, { definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] }, on: ON, by: 'legal_entity' });
    expect(preview).toMatchObject({ total: 15, by: 'legal_entity', minimum: 5 });
    const cells = new Map(preview.cells.map(cell => [cell.key, cell]));
    expect(cells.get(c.first)).toEqual({ key: c.first, count: 7, hidden: null });
    expect(cells.get(c.second)).toEqual({ key: c.second, count: null, hidden: 'complementary' });
    expect(cells.get(c.third)).toEqual({ key: c.third, count: null, hidden: 'fewer_than_minimum' });
    const byEstablishment = await previewAudience(t.ctx, { definition: { groups: [[]] }, on: ON, by: 'establishment' });
    expect(byEstablishment.cells).toEqual([{ key: MANAUS, count: 15, hidden: null }]);
  });

  it('names members only inside the author\'s Grant population, and nobody without a Grant', async () => {
    const t = await createTestContext({ permissions: ['huvela.audiences.use'] });
    const c = await crowd(t);
    const definition = { groups: [[{ kind: 'establishment', values: [MANAUS] }]] };
    const ungranted = await previewAudience(t.ctx, { definition, on: ON });
    expect(ungranted).toMatchObject({ total: 15, names: [], moreNames: 0, outsideCover: 15 });

    const author = await t.asUser({ id: 'author' }, { permissions: ['huvela.audiences.use'] });
    await grantFor(t, author, { capabilities: ['huvela.audiences.use'], dataClasses: ['directory'], legalEntityIds: [c.first] });
    const granted = await previewAudience(author.ctx, { definition, on: ON });
    expect(granted.names.map(person => person.name)).toEqual(['Alfa A', 'Alfa B', 'Alfa C', 'Alfa D', 'Alfa E', 'Alfa F', 'Alfa G']);
    expect(granted).toMatchObject({ total: 15, moreNames: 0, outsideCover: 8 });
    expect(await searchAudiencePeople(author.ctx, { text: 'beta' })).toEqual([]);
    expect((await searchAudiencePeople(author.ctx, { text: 'alfa' })).map(person => person.name)).toHaveLength(7);

    const { version } = await defineAudience(t.ctx, { definition: { groups: [], persons: [c.firsts[0]!.personId, c.seconds[0]!.personId] } });
    const described = await describeAudience(author.ctx, { version });
    expect(described.persons).toEqual([{ personId: c.firsts[0]!.personId, name: 'Alfa A' }, { personId: c.seconds[0]!.personId, name: null }]);
    expect((await previewAudience(author.ctx, { version, on: ON })).total).toBe(2);
  });

  it('takes a stored version or a definition, never both', async () => {
    const t = await createTestContext({ permissions: ['huvela.audiences.use'] });
    const { version } = await defineAudience(t.ctx, { definition: { groups: [[]] } });
    await expect(previewAudience(t.ctx, { version, definition: { groups: [[]] } })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.version_or_definition' });
    await expect(previewAudience(t.ctx, {})).rejects.toMatchObject({ code: 'invalid_input' });
  });
});

describe('Named Audiences', () => {
  it('saves, renames, versions and archives a Named Audience, with a name unique ignoring case', async () => {
    const t = await createTestContext();
    const saved = await expectAuditEvent(t, {
      action: 'audience.audience.created',
      subject: { kind: 'audience' },
      changed: [{ field: 'audience_definition.name', to: 'Fábrica Manaus' }],
    }, () => saveNamedAudience(t.ctx, { name: ' Fábrica Manaus ', definition: { groups: [[{ kind: 'establishment', values: [MANAUS] }]] } }));
    expect(saved).toMatchObject({ name: 'Fábrica Manaus', latestNumber: 1, archivedAt: null, version: 1 });
    await expect(saveNamedAudience(t.ctx, { name: 'fábrica manaus', definition: { groups: [[]] } }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.audience.errors.name_taken' });
    await expect(saveNamedAudience(t.ctx, { name: '  ', definition: { groups: [[]] } })).rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.audience.errors.name_required' });

    const renamed = await saveNamedAudience(t.ctx, { audienceId: saved.id, name: 'Planta Manaus' }, { expectedVersion: saved.version });
    expect(renamed).toMatchObject({ name: 'Planta Manaus', latestNumber: 1, version: 2 });
    const edited = await saveNamedAudience(t.ctx, { audienceId: saved.id, definition: { groups: [[{ kind: 'establishment', values: [MANAUS, SAO_PAULO] }]] } }, { expectedVersion: 2 });
    expect(edited).toMatchObject({ latestNumber: 2, version: 3 });
    expect(edited.latestVersion).not.toBe(saved.latestVersion);
    await expect(saveNamedAudience(t.ctx, { audienceId: saved.id, name: 'Outro' }, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'version_conflict' });

    const other = await saveNamedAudience(t.ctx, { name: 'Gestores de pessoas', definition: { groups: [[{ kind: 'manages_people' }]] } });
    await defineAudience(t.ctx, { definition: { groups: [[]] }, owner: 'intranet' });
    expect((await namedAudiences(t.ctx, {})).items.map(item => [item.name, item.latestNumber])).toEqual([['Gestores de pessoas', 1], ['Planta Manaus', 2]]);

    const archived = await archiveNamedAudience(t.ctx, { audienceId: other.id }, { expectedVersion: other.version });
    expect(archived.archivedAt).not.toBeNull();
    expect((await namedAudiences(t.ctx, {})).items.map(item => item.name)).toEqual(['Planta Manaus']);
    expect((await namedAudiences(t.ctx, { includeArchived: true })).items).toHaveLength(2);
    await expect(defineAudience(t.ctx, { audienceId: other.id, definition: { groups: [[]] } })).rejects.toMatchObject({ code: 'domain_rule_violated', i18nKey: 'huvela.audience.errors.archived' });
    expect(await saveNamedAudience(t.ctx, { name: 'Gestores de pessoas', definition: { groups: [[{ kind: 'manages_people' }]] } })).toMatchObject({ latestNumber: 1 });
    expect(await snapshotAudience(t.ctx, { version: archived.latestVersion, on: ON })).toEqual([]);
  });
});

describe('Persons a version lists', () => {
  it('move to the surviving Person when two Persons are merged', async () => {
    const t = await createTestContext();
    const w = await world(t);
    const { version } = await defineAudience(t.ctx, { definition: { groups: [], persons: [w.ana.personId, w.bia.personId], exclusions: { persons: [w.ana.personId] } } });
    const repoint = mergeRepoints().find(item => item.module === 'audience')!;
    const merge = defineCommand('test.mergeAudience103', async (ctx) => {
      await repoint.repoint(ctx, { from: w.ana.personId, to: w.bia.personId });
      await recordTestAuditEvent(ctx);
    });
    await merge(t.ctx, {});
    const described = await describeAudience(t.ctx, { version });
    expect(described.persons.map(person => person.personId)).toEqual([w.bia.personId]);
    expect(described.exclusions.persons.map(person => person.personId)).toEqual([w.bia.personId]);
  });
});

describe('the demo', () => {
  it('saves the two Named Audiences of the story', async () => {
    const t = await createTestContext();
    await loadDemo(t.ctx, { seeds: [{ module: 'structure', demo: structureDemo }, { module: 'audience', demo: demo! }] });
    expect((await namedAudiences(t.ctx, {})).items.map(item => item.name)).toEqual(['Fábrica Manaus', 'Gestores de pessoas']);
  });
});

describe('routes', () => {
  it('saves, edits with If-Match and previews through the screens API', async () => {
    const t = await createTestContext({ permissions: ['huvela.audiences.use'] });
    const created = await t.request(createNamedRoute, { method: 'POST', body: { name: 'Planta', definition: { groups: [[{ kind: 'manages_people' }]] } } });
    expect(created).toMatchObject({ status: 201, body: { name: 'Planta', version: 1 } });
    const id = (created.body as { id: string }).id;
    const edited = await t.request(updateNamedRoute, { method: 'PATCH', params: { id }, body: { name: 'Planta Manaus' }, headers: { 'if-match': '"1"' } });
    expect(edited).toMatchObject({ status: 200, body: { name: 'Planta Manaus', version: 2 } });
    const stale = await t.request(updateNamedRoute, { method: 'PATCH', params: { id }, body: { name: 'Outro' }, headers: { 'if-match': '"1"' } });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
    const forbidden = await t.request(previewRoute, { method: 'POST', body: { definition: { groups: [[{ kind: 'religion', values: ['x'] }]] } } });
    expect(forbidden).toMatchObject({ status: 422, body: { code: 'domain_rule_violated' } });
    const listed = await t.request(namedRoute, { method: 'GET' });
    expect(listed).toMatchObject({ status: 200, body: { items: [{ name: 'Planta Manaus' }] } });
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/audience/versions/[id]',
    route: versionRoute,
    arrange: async (t) => {
      const { version } = await defineAudience(t.ctx, { definition: { groups: [[{ kind: 'manages_people' }]] } });
      return { params: { id: version } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/audience/named',
    route: namedRoute,
    arrange: async (t) => {
      await saveNamedAudience(t.ctx, { name: 'Gestores', definition: { groups: [[{ kind: 'manages_people' }]] } });
      return {};
    },
    anotherOrganization: response => expect(response.body).toEqual({ items: [] }),
  });
});
