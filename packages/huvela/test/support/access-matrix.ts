/**
 * The access-case matrix: a route declares, as data, how to arrange a subject it serves, and the
 * matrix runs the same cases for every route.
 *
 * Cases every route runs:
 * - **the Host denies**: a session without the route's Permission gets 403 `no_permission`;
 * - **another Organization**: a subject arranged in one Organization is requested from another
 *   (holding the route's Permission) and must not be served (404 `not_found` by default).
 *
 * Cases a route declares, each given a subject the matrix makes: two Legal Entities, and a Person
 * with a relationship in the first (`subject`), in the fake people port.
 * - `population`: a viewer whose Grant covers only the other Legal Entity does not get the subject;
 *   one whose Grant covers its Legal Entity does.
 * - `dataClasses`: a viewer whose Grant lacks the declared classes gets the response without the
 *   declared fields; one with every class gets them.
 * - `secondRelationship`: the Person also has a relationship in the other Legal Entity; a viewer
 *   covering only the first never sees the second's id, in rows, counts or lists.
 * - `selfWrite`: a viewer linked to the subject Person, holding a Grant over everyone, is refused a
 *   write about themself (`no_access`, rule `access.no_self_write`).
 * - `selfOnly`: a viewer with a Grant over everyone does not get the record; its subject, linked
 *   and holding no Grant, does.
 * - `requiresReason`: without a reason the read is `invalid_input`; with one it succeeds and the
 *   access log keeps the reason.
 * - `involvement`: an Involvement Rule (ADR 0174). `arrange` makes the given `member` Person take
 *   part in the record it creates, over `[from, until)`; a viewer linked to that Person, holding
 *   every Host Permission and no Grant, gets the record of a current membership and not those of an
 *   ended or a future one; a viewer linked to another Person gets none.
 *
 * The arranging user holds every Host Permission and a Grant over everyone with every capability of
 * the Manifest and every class, so `arrange` can call the area's commands.
 *
 * ```ts
 * describeAccessCases({
 *   name: 'GET /api/huvela/ui/example/notes/[id]',
 *   route: getNoteRoute,
 *   arrange: async (t) => {
 *     const note = await createNote(t.ctx, { title: 'Holiday plan' });
 *     return { params: { id: note.id } };
 *   },
 *   population: {
 *     capability: 'huvela.people.view',
 *     arrange: async (t, subject) => ({ request: { params: { id: (await createRecord(t.ctx, subject)).id } } }),
 *   },
 * });
 * ```
 */
import { and, eq } from 'drizzle-orm';
import type { EventHandler } from 'h3';
import { describe, expect, it } from 'vitest';
import { huvelaApp } from '../../huvela.app';
import { DATA_CLASSES, type DataClass } from '../../server/db/schema/columns';
import { accessLog } from '../../server/kernel/audit/schema';
import { ANY_SESSION, describeHuvelaRoute } from '../../server/kernel/http';
import type { Id } from '../../server/kernel/ids';
import { LocalDate } from '../../server/kernel/time';
import { grantFor, linkFor, testLegalEntities } from './access';
import { type TestContext, type TestRequest, type TestResponse, createTestContext } from './context';

/** The subject the matrix makes for a declared case. */
export interface AccessSubject {
  readonly personId: Id;
  readonly relationshipId: Id;
  /** The Legal Entity of the subject's relationship. */
  readonly legalEntityId: Id;
  /** Another Legal Entity of the Organization. */
  readonly otherLegalEntityId: Id;
}

/** A Person with one relationship inside the viewer's population and one outside. */
export interface TwoRelationships {
  readonly personId: Id;
  readonly inside: { readonly relationshipId: Id; readonly legalEntityId: Id };
  readonly outside: { readonly relationshipId: Id; readonly legalEntityId: Id };
}

/** A subject whose record `arrange` must make the `member` Person take part in, over `[from, until)`. */
export interface InvolvementSubject extends AccessSubject {
  readonly member: { readonly personId: Id; readonly from: LocalDate; readonly until: LocalDate | null };
}

/** What a declared case's `arrange` returns: the request, and the strings whose presence in a response reveals the subject. */
export interface ArrangedRequest {
  readonly request: TestRequest;
  /** Default: the subject's Person and relationship ids. */
  readonly markers?: readonly string[];
}

interface DeclaredCase<S> {
  /** The capability the route's entry point reads or writes under (`huvela.people.view`). */
  readonly capability: string;
  readonly arrange: (t: TestContext, subject: S) => Promise<ArrangedRequest>;
}

export interface AccessCases {
  /** How the cases are titled, usually the method and path. */
  readonly name: string;
  readonly route: EventHandler;
  /** Creates a subject in `t`'s Organization and returns the request that reads or changes it. */
  readonly arrange: (t: TestContext) => Promise<TestRequest>;
  /** What another Organization's request must get: `'not_found'` (default) or an assertion of its own. */
  readonly anotherOrganization?: 'not_found' | ((response: TestResponse) => void);
  /** Population exclusion. `expect`: `not_found` (default, a route about one subject) or `absent` (a list). */
  readonly population?: DeclaredCase<AccessSubject> & { readonly expect?: 'not_found' | 'absent' };
  /** Data Class removal: without `classes`, the response holds none of `fields` (property names, at any depth). */
  readonly dataClasses?: DeclaredCase<AccessSubject> & { readonly classes: readonly DataClass[]; readonly fields: readonly string[] };
  /** A second relationship outside the population is never revealed. */
  readonly secondRelationship?: DeclaredCase<TwoRelationships>;
  /** A write about oneself is refused even under a Grant over everyone. */
  readonly selfWrite?: DeclaredCase<AccessSubject>;
  /** A self-only record: `expect` is what a Grant holder gets, `not_found` (default) or `absent`. */
  readonly selfOnly?: DeclaredCase<AccessSubject> & { readonly expect?: 'not_found' | 'absent' };
  /** A read that requires a reason: `withReason` adds one to the arranged request. */
  readonly requiresReason?: DeclaredCase<AccessSubject> & { readonly withReason: (request: TestRequest, reason: string) => TestRequest };
  /** An Involvement Rule reaches the record for a current member only; `expect` is what others get, `not_found` (default) or `absent`. */
  readonly involvement?: {
    readonly arrange: (t: TestContext, subject: InvolvementSubject) => Promise<ArrangedRequest>;
    readonly expect?: 'not_found' | 'absent';
  };
}

const START = LocalDate.parse('2024-01-02');
const EVERY_CAPABILITY = huvelaApp.permissions.map(permission => permission.code);

/** Gives the arranging user a Grant over everyone with every capability and class, so `arrange` may call commands. */
async function arranging(t: TestContext): Promise<void> {
  await grantFor(t, t, { capabilities: EVERY_CAPABILITY });
}

/** An Organization with the arranging user's broad Grant, two Legal Entities and a subject in the first. */
async function setUp(): Promise<{ t: TestContext; subject: AccessSubject }> {
  const t = await createTestContext({ permissions: 'all' });
  await arranging(t);
  const [legalEntityId, otherLegalEntityId] = await testLegalEntities(t, 2);
  const relationship = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: legalEntityId!, start: START });
  return { t, subject: { personId: relationship.personId, relationshipId: relationship.relationshipId, legalEntityId: legalEntityId!, otherLegalEntityId: otherLegalEntityId! } };
}

const markersOf = (arranged: ArrangedRequest, subject: { personId: Id; relationshipId: Id }) => arranged.markers ?? [subject.personId, subject.relationshipId];

/** The property names anywhere in a JSON value. */
function keysIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach(item => keysIn(item, found));
  else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      found.add(key);
      keysIn(item, found);
    }
  }
  return found;
}

function expectHidden(response: TestResponse, how: 'not_found' | 'absent', markers: readonly string[]): void {
  if (how === 'not_found') {
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: 'not_found' });
    return;
  }
  expect(response.status).toBe(200);
  const text = JSON.stringify(response.body);
  for (const marker of markers) expect(text).not.toContain(marker);
}

function expectShown(response: TestResponse, markers: readonly string[]): void {
  expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
  const text = JSON.stringify(response.body);
  for (const marker of markers) expect(text).toContain(marker);
}

export function describeAccessCases(cases: AccessCases): void {
  const declared = describeHuvelaRoute(cases.route);
  describe(`access cases: ${cases.name}`, () => {
    it('the route is made with defineHuvelaRoute and names a Permission', () => {
      expect(declared, 'not a Huvela route').not.toBeNull();
      expect(declared!.permission).not.toBe(ANY_SESSION);
    });
    if (!declared || declared.permission === ANY_SESSION) return;
    const permission = declared.permission;

    it('the Host denies: a session without the Permission gets no_permission', async () => {
      const t = await createTestContext({ permissions: 'all' });
      await arranging(t);
      const request = await cases.arrange(t);
      t.session.revoke(permission);
      const response = await t.request(cases.route, request);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: 'no_permission' });
    });

    it('another Organization: a subject of one Organization is not served to another', async () => {
      const t = await createTestContext({ permissions: 'all' });
      await arranging(t);
      const request = await cases.arrange(t);
      const other = await t.otherOrganization({ permissions: [permission] });
      const response = await other.request(cases.route, request);
      if (typeof cases.anotherOrganization === 'function') {
        cases.anotherOrganization(response);
      }
      else {
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: 'not_found' });
      }
    });

    const population = cases.population;
    if (population) {
      it('population exclusion: a Grant over another Legal Entity does not reach the subject; one over its Legal Entity does', async () => {
        const { t, subject } = await setUp();
        const arranged = await population.arrange(t, subject);
        const outside = await t.asUser({ id: 'viewer-outside' }, { permissions: 'all' });
        await grantFor(t, outside, { capabilities: [population.capability], legalEntityIds: [subject.otherLegalEntityId] });
        expectHidden(await outside.request(cases.route, arranged.request), population.expect ?? 'not_found', markersOf(arranged, subject));
        const inside = await t.asUser({ id: 'viewer-inside' }, { permissions: 'all' });
        await grantFor(t, inside, { capabilities: [population.capability], legalEntityIds: [subject.legalEntityId] });
        expectShown(await inside.request(cases.route, arranged.request), markersOf(arranged, subject));
      });
    }

    const dataClasses = cases.dataClasses;
    if (dataClasses) {
      it(`Data Class removal: without ${dataClasses.classes.join(', ')} the response holds none of ${dataClasses.fields.join(', ')}`, async () => {
        const { t, subject } = await setUp();
        const arranged = await dataClasses.arrange(t, subject);
        const lacking = await t.asUser({ id: 'viewer-lacking' }, { permissions: 'all' });
        await grantFor(t, lacking, { capabilities: [dataClasses.capability], dataClasses: DATA_CLASSES.filter(item => !dataClasses.classes.includes(item)) });
        const response = await lacking.request(cases.route, arranged.request);
        expect(response.status, JSON.stringify(response.body)).toBe(200);
        const keys = keysIn(response.body);
        for (const field of dataClasses.fields) expect(keys.has(field), `${field} is returned`).toBe(false);
        const holding = await t.asUser({ id: 'viewer-holding' }, { permissions: 'all' });
        await grantFor(t, holding, { capabilities: [dataClasses.capability] });
        const full = keysIn((await holding.request(cases.route, arranged.request)).body);
        for (const field of dataClasses.fields) expect(full.has(field), `${field} is missing with every class`).toBe(true);
      });
    }

    const second = cases.secondRelationship;
    if (second) {
      it('a second relationship outside the population is not revealed', async () => {
        const { t, subject } = await setUp();
        const outside = t.people.addRelationship({ personId: subject.personId, legalEntityId: subject.otherLegalEntityId, start: START });
        const person: TwoRelationships = {
          personId: subject.personId,
          inside: { relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId },
          outside: { relationshipId: outside.relationshipId, legalEntityId: subject.otherLegalEntityId },
        };
        const arranged = await second.arrange(t, person);
        const viewer = await t.asUser({ id: 'viewer-one-entity' }, { permissions: 'all' });
        await grantFor(t, viewer, { capabilities: [second.capability], legalEntityIds: [subject.legalEntityId] });
        const response = await viewer.request(cases.route, arranged.request);
        expect(response.status, JSON.stringify(response.body)).toBeLessThan(300);
        expect(JSON.stringify(response.body)).not.toContain(outside.relationshipId);
      });
    }

    const selfWrite = cases.selfWrite;
    if (selfWrite) {
      it('a write about oneself is refused even under a Grant over everyone', async () => {
        const { t, subject } = await setUp();
        const arranged = await selfWrite.arrange(t, subject);
        const self = await t.asUser({ id: 'viewer-self' }, { permissions: 'all' });
        await linkFor(t, self, subject.personId);
        await grantFor(t, self, { capabilities: [selfWrite.capability] });
        const response = await self.request(cases.route, arranged.request);
        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: 'no_access', details: { rule: 'access.no_self_write' } });
      });
    }

    const selfOnly = cases.selfOnly;
    if (selfOnly) {
      it('a self-only record is returned to its subject and to no Grant', async () => {
        const { t, subject } = await setUp();
        const arranged = await selfOnly.arrange(t, subject);
        const holder = await t.asUser({ id: 'viewer-granted' }, { permissions: 'all' });
        await grantFor(t, holder, { capabilities: [selfOnly.capability] });
        expectHidden(await holder.request(cases.route, arranged.request), selfOnly.expect ?? 'not_found', markersOf(arranged, subject));
        const self = await t.asUser({ id: 'viewer-subject' }, { permissions: 'all' });
        await linkFor(t, self, subject.personId);
        expectShown(await self.request(cases.route, arranged.request), markersOf(arranged, subject));
      });
    }

    const reasoned = cases.requiresReason;
    if (reasoned) {
      it('a read that requires a reason is refused without one and logs the one given', async () => {
        const { t, subject } = await setUp();
        const arranged = await reasoned.arrange(t, subject);
        const viewer = await t.asUser({ id: 'viewer-reasoned' }, { permissions: 'all' });
        await grantFor(t, viewer, { capabilities: [reasoned.capability] });
        const refused = await viewer.request(cases.route, arranged.request);
        expect(refused.status).toBe(400);
        expect(refused.body).toMatchObject({ code: 'invalid_input' });
        const reason = 'Data-subject request DSR-0042';
        expectShown(await viewer.request(cases.route, reasoned.withReason(arranged.request, reason)), markersOf(arranged, subject));
        const logged = await t.db.select({ reason: accessLog.reason }).from(accessLog)
          .where(and(eq(accessLog.organizationId, t.organization.id), eq(accessLog.actorId, 'viewer-reasoned')));
        expect(logged.length).toBeGreaterThan(0);
        expect(logged.every(row => row.reason === reason)).toBe(true);
      });
    }

    const involvement = cases.involvement;
    if (involvement) {
      it('an Involvement Rule reaches the record of a current member only', async () => {
        const { t, subject } = await setUp();
        const member = t.people.addRelationship({ name: 'Matrix Member', legalEntityId: subject.legalEntityId, start: START });
        const other = t.people.addRelationship({ name: 'Matrix Bystander', legalEntityId: subject.legalEntityId, start: START });
        const arrangeFor = async (from: string, until: string | null) => {
          const person = t.people.addRelationship({ name: 'Matrix Subject', legalEntityId: subject.legalEntityId, start: START });
          const own: AccessSubject = { ...subject, personId: person.personId, relationshipId: person.relationshipId };
          const arranged = await involvement.arrange(t, {
            ...own,
            member: { personId: member.personId, from: LocalDate.parse(from), until: until === null ? null : LocalDate.parse(until) },
          });
          return { arranged, markers: markersOf(arranged, own) };
        };
        const current = await arrangeFor('2020-01-01', null);
        const ended = await arrangeFor('2020-01-01', '2021-01-01');
        const future = await arrangeFor('2099-01-01', null);
        const viewer = await t.asUser({ id: 'viewer-member' }, { permissions: 'all' });
        await linkFor(t, viewer, member.personId);
        const bystander = await t.asUser({ id: 'viewer-bystander' }, { permissions: 'all' });
        await linkFor(t, bystander, other.personId);
        const how = involvement.expect ?? 'not_found';
        expectShown(await viewer.request(cases.route, current.arranged.request), current.markers);
        expectHidden(await viewer.request(cases.route, ended.arranged.request), how, ended.markers);
        expectHidden(await viewer.request(cases.route, future.arranged.request), how, future.markers);
        expectHidden(await bystander.request(cases.route, current.arranged.request), how, current.markers);
      });
    }
  });
}
