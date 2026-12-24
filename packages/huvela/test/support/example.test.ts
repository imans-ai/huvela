/**
 * The example test: how a module's entry point and its routes are tested with the harness. Copy its
 * shape for a new feature (success, typed errors, the audit event, a version conflict, access
 * cases).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { HuvelaError } from '../../server/kernel/errors';
import { people } from '../../server/kernel/people-port';
import { defineQuery } from '../../server/kernel/http';
import { LocalDate } from '../../server/kernel/time';
import { deterministicId } from '../../server/kernel/ids';
import { createFixtureTables, createTestContext, describeAccessCases, expectAuditEvent } from '.';
import { createNote, getNote, listNotes, renameNote } from './example';
import { exampleNote } from './example/schema';
import { createNoteRoute, getNoteRoute, renameNoteRoute } from './example/routes';

beforeAll(() => createFixtureTables({ exampleNote }));

describe('the entry point', () => {
  it('creates a note with the next number of the year', async () => {
    const t = await createTestContext();
    const first = await createNote(t.ctx, { title: 'Holiday plan' });
    const second = await createNote(t.ctx, { title: 'Shift swap' });
    expect([first.number, second.number]).toEqual(['N-2026-0001', 'N-2026-0002']);
    expect(await getNote(t.ctx, { id: first.id })).toEqual(first);
  });

  it('refuses a rename based on a stale version', async () => {
    const t = await createTestContext();
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    await renameNote(t.ctx, { id: note.id, title: 'Holiday plan 2027' }, { expectedVersion: 1 });
    await expect(renameNote(t.ctx, { id: note.id, title: 'Late edit' }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'version_conflict', details: { expected: 1, current: 2 } });
    expect((await getNote(t.ctx, { id: note.id })).title).toBe('Holiday plan 2027');
  });

  it('records who renamed the note and what changed', async () => {
    const t = await createTestContext();
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    await expectAuditEvent(t, {
      action: 'example.note.renamed',
      subject: { kind: 'example_note', id: note.id },
      changed: [{ field: 'example_note.title', from: 'Holiday plan', to: 'Holiday plan 2027' }],
    }, () => renameNote(t.ctx, { id: note.id, title: 'Holiday plan 2027' }));
  });

  it('reports a missing note as not_found', async () => {
    const t = await createTestContext();
    const error = await getNote(t.ctx, { id: deterministicId('example', 'nothing') }).catch(e => e);
    expect(HuvelaError.is(error, 'not_found')).toBe(true);
  });

  it('never sees another Organization\'s notes', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    const mine = await createNote(t.ctx, { title: 'Mine' });
    await createNote(other.ctx, { title: 'Theirs' });
    expect((await listNotes(t.ctx, {})).map(note => note.title)).toEqual(['Mine']);
    await expect(getNote(other.ctx, { id: mine.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the routes', () => {
  it('create, read and rename through the route wrapper', async () => {
    const t = await createTestContext({ permissions: ['huvela.example.manage', 'huvela.example.view'] });
    const created = await t.request<{ id: string; version: number }>(createNoteRoute, { method: 'POST', body: { title: '  Holiday plan ' } });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ title: 'Holiday plan', number: 'N-2026-0001', version: 1 });

    const renamed = await t.request(renameNoteRoute, {
      method: 'PATCH', params: { id: created.body.id }, body: { title: 'Holiday plan 2027' }, headers: { 'if-match': '"1"' },
    });
    expect(renamed).toMatchObject({ status: 200, body: { title: 'Holiday plan 2027', version: 2 } });

    const stale = await t.request(renameNoteRoute, {
      method: 'PATCH', params: { id: created.body.id }, body: { title: 'Late edit' }, headers: { 'if-match': '"1"' },
    });
    expect(stale).toMatchObject({ status: 409, body: { code: 'version_conflict', i18nKey: 'huvela.errors.version_conflict' } });
  });

  it('give typed errors for invalid input and a missing Permission', async () => {
    const t = await createTestContext({ permissions: ['huvela.example.view'] });
    const invalid = await t.request(getNoteRoute, { params: { id: 'not-an-id' } });
    expect(invalid).toMatchObject({ status: 400, body: { code: 'invalid_input', details: { issues: [{ path: ['id'] }] } } });
    const forbidden = await t.request(createNoteRoute, { method: 'POST', body: { title: 'Holiday plan' } });
    expect(forbidden).toMatchObject({ status: 403, body: { code: 'no_permission' } });
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/example/notes/[id]',
  route: getNoteRoute,
  arrange: async (t) => {
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    return { params: { id: note.id } };
  },
});

describeAccessCases({
  name: 'PATCH /api/huvela/ui/example/notes/[id]',
  route: renameNoteRoute,
  arrange: async (t) => {
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    return { method: 'PATCH', params: { id: note.id }, body: { title: 'Renamed' } };
  },
});

describe('the fakes', () => {
  it('the people port answers what the test put in it', async () => {
    const t = await createTestContext();
    const legalEntityId = deterministicId('example', 'legal-entity');
    const start = LocalDate.parse('2024-01-02');
    const maria = t.people.addRelationship({ name: 'Maria Souza', legalEntityId, start });
    const joao = t.people.addRelationship({ name: 'João Lima', legalEntityId, start, managerId: maria.relationshipId });
    // Kernel code reaches the port through `people(ctx)` inside an operation.
    const teamOf = defineQuery('example.teamOf', async (ctx, input: { managerId: typeof maria.relationshipId }) => {
      const ids = await people(ctx).reports(ctx, { managerRelationshipId: input.managerId, on: LocalDate.parse('2026-11-14'), depth: 1 });
      return people(ctx).displayNames(ctx, { personIds: [joao.personId].filter(() => ids.includes(joao.relationshipId)), purpose: 'everyday' });
    });
    expect([...(await teamOf(t.ctx, { managerId: maria.relationshipId })).values()]).toEqual(['João Lima']);
  });

  it('jobs wait until the test runs them; storage keeps what was put', async () => {
    const t = await createTestContext();
    await t.ctx.jobs.enqueue('huvela.example.remind', { noteId: 'n-1' }, { delaySeconds: 3600 });
    expect(t.jobs.pending).toMatchObject([{ name: 'huvela.example.remind', delaySeconds: 3600 }]);
    const seen: unknown[] = [];
    await t.jobs.run({ handlers: { 'huvela.example.remind': async job => void seen.push(job.payload) } });
    expect(seen).toEqual([{ noteId: 'n-1' }]);
    expect(t.jobs.pending).toEqual([]);

    await t.ctx.storage.put({ key: 'example/a.txt', contentType: 'text/plain', body: new TextEncoder().encode('hello') });
    expect(t.storage.keys()).toEqual(['example/a.txt']);
  });
});
