# Test support

The test harness. Tests import it from `test/support`
(the folder's `index.ts`). Nothing here boots Nuxt or a Host. Each test file gets its own
in-memory Postgres (PGlite), with every committed migration in `drizzle/` applied the way a Host
applies them.

`example/` is a small module (a table, an entry point and three routes) that exists only so the
harness has something to show. `example.test.ts` is the test to copy for a new feature.

## A test context

```ts
import { createTestContext } from '../support';

const t = await createTestContext({ clock: fixedClock(Instant.parse('2026-11-14T12:00:00Z')), organization: 'org-a' });
const note = await createNote(t.ctx, { title: 'Holiday plan' });   // call the entry point with t.ctx
```

- Both options are optional. By default each context gets a new Organization and a fixed clock at
  `TEST_NOW`.
- `t.ctx` is the request context entry points take. The context's Organization comes from the
  fake session and is never an input.
- `t.session` is the fake Host session. It holds no Permissions unless you pass
  `permissions: [...]` or `'all'`. Change them with `t.session.grant(...)` and
  `t.session.revoke(...)`.
- `t.jobs` holds jobs until the test runs them. Read `t.jobs.pending`, and run them with
  `t.jobs.run({ handlers })`. Without `handlers`, a job runs on the handler registered with
  `registerAppJobHandler`.
- `t.storage` keeps objects in memory. `t.storage.keys()` lists what was stored.
- `t.otherOrganization()` returns a second context on the same database, with the same clock. Use
  it to prove that rows never cross Organizations.
- `t.request(route, { method, params, query, body, headers })` calls a route made with
  `defineHuvelaRoute` through h3, as this session. It returns `{ status, body, headers }`.
- `t.db` is the raw database. Use it only to arrange rows that no entry point can create yet.
  Make assertions through entry points.
- `createFixtureTables({ table })` creates tables that exist only in tests, such as the example's
  `example_note`.

## Audit events

Every test context installs what the server installs at boot (the composition root), so a command
that records no audit event is refused at commit, as in production. Assert *which* event a command
recorded with `expectAuditEvent`:

```ts
await expectAuditEvent(t, {
  action: 'example.note.renamed',
  subject: { kind: 'example_note', id: note.id },
  changed: [{ field: 'example_note.title', from: 'Holiday plan', to: 'Holiday plan 2027' }],
}, () => renameNote(t.ctx, { id: note.id, title: 'Holiday plan 2027' }));
```

- `auditEventsOf(t)` lists the Organization's events, oldest first.
- A command declared inside a test file to exercise a kernel mechanism records
  `recordTestAuditEvent(ctx)`.
- `expectImmutable(t, table)` asserts that a migration made a table immutable (below).

## Calling a route

```ts
const t = await createTestContext({ permissions: ['huvela.example.manage'] });
const response = await t.request(renameNoteRoute, {
  method: 'PATCH', params: { id }, body: { title: 'New' }, headers: { 'if-match': '"1"' },
});
expect(response).toMatchObject({ status: 409, body: { code: 'version_conflict' } });
```

## The fake people port

Every test context has a fake people port in `t.people`. Kernel code reads it with `people(ctx)`,
the same call that will later reach the people area. Add the facts the test needs:

```ts
const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start: LocalDate.parse('2024-01-02') });
const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start, managerId: maria.relationshipId });
t.people.setUnitHead(unitId, maria.relationshipId);
// in an operation: await people(ctx).managerOf(ctx, { relationshipId: joao.relationshipId, on }) → { relationshipId: maria…, source: 'explicit' }
```

The fake keeps one version of each fact. A relationship is in force from `start` to `end`. Its
manager, Establishment, Work Location and units do not change over time.

## The access-case matrix

Declare once how to arrange a subject a route serves. The matrix then runs the shared access cases
against that route:

```ts
describeAccessCases({
  name: 'GET /api/huvela/ui/example/notes/[id]',
  route: getNoteRoute,
  arrange: async (t) => {
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    return { params: { id: note.id } };
  },
  // anotherOrganization: response => expect(response.body).toEqual({ items: [] }),  // for list routes
});
```

It always runs two cases:

- **The Host denies.** A session without the route's Permission gets 403 `no_permission`.
- **Another Organization.** The subject is requested from a second Organization that holds the
  Permission. The default expectation is 404 `not_found`.

Population exclusion and Data Class removal run for a route that declares them (`population`,
`dataClasses`; see `access-matrix.ts`).

## Schema drift

`test/db/migrations.test.ts` applies the committed migrations to an empty database. It then asks
drizzle-kit what it would still have to change to reach the schema declared in code. The answer
must be "nothing". If you change a `schema.ts`, generate the migration as `drizzle/README.md`
says until the drift check passes.
