/**
 * The audit kernel on the in-memory database (ADR 0011): audit events and their commit check, the
 * access log, the evidence chain, and the triggers that make the tables immutable with the disposal
 * path as the only way past them. No database extension is loaded.
 */
import { sql } from 'drizzle-orm';
import { text } from 'drizzle-orm/pg-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { classified, idColumn, moneyColumns, tenantTable } from '../../../server/db/schema/columns';
import {
  appendEvidence, exemptFromAudit, recordAuditEvent, underDisposal, verifyEvidenceChain, writeAccessLog,
} from '../../../server/kernel/audit';
import { privacy } from '../../../server/kernel/audit/privacy';
import { accessLog, auditEvent, evidenceChainEntry } from '../../../server/kernel/audit/schema';
import { type CommandContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import { type Id, deterministicId, newId } from '../../../server/kernel/ids';
import {
  type TestContext, auditEventsOf, createFixtureTables, createTestContext, expectAuditEvent, expectImmutable,
  recordTestAuditEvent, testDatabase, testSubjectKind,
} from '../../support';
import { createNote, noteKind, renameNote } from '../../support/example';
import { exampleNote } from '../../support/example/schema';

/** A fixture aggregate with a sensitive column, to prove what an audit event may hold. */
const salaryNote = tenantTable('audit_test_salary', {
  label: text('label').notNull(),
  socialName: classified(text('social_name'), 'personal_identity'),
  ...classified(moneyColumns('base', { scale: 2 }), 'compensation'),
});

/** A fixture Evidence table, made immutable the way a module's migration does it. */
const punch = tenantTable('audit_test_punch', {
  personId: idColumn('person_id').notNull(),
  payload: text('payload').notNull(),
});

beforeAll(async () => {
  await createFixtureTables({ exampleNote, salaryNote, punch });
  const { db } = await testDatabase();
  await db.execute(sql`select "huvela"."make_immutable"('"huvela"."audit_test_punch"')`);
});

const subject = { kind: testSubjectKind, id: deterministicId('test', 'subject') };

const run = <T>(name: string, body: (ctx: CommandContext) => Promise<T>) => defineCommand(`test.${name}`, async ctx => body(ctx));

/** Runs raw SQL in its own transaction as the disposal path would, bypassing every entry point. */
async function tamper(t: TestContext, statement: ReturnType<typeof sql>) {
  await t.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('huvela.disposal_organization', ${t.organization.id}, true)`);
    await tx.execute(statement);
  });
}

/** The database error (Drizzle wraps it in a "Failed query" error) says the rows are immutable. */
async function expectRefusedAsImmutable(attempt: Promise<unknown>) {
  const error = await attempt.then(() => null, (failure: unknown) => failure as Error & { cause?: Error });
  expect(error, 'the statement was refused').not.toBeNull();
  expect(`${error!.message} ${error!.cause?.message ?? ''}`).toMatch(/its rows are immutable/);
}

describe('the commit check', () => {
  it('appends and verifies a command with enough audit events to exceed one SQL bind', async () => {
    const t = await createTestContext();
    const count = 9_400;
    const bulk = run('bulkAudit', async (ctx) => {
      for (let i = 0; i < count; i += 1) await recordAuditEvent(ctx, { action: 'test.bulk.recorded', subject });
    });
    await bulk(t.ctx, {});
    expect(await verifyEvidenceChain(t.ctx)).toMatchObject({ valid: true, checked: count, head: { sequence: count } });
  }, 120_000);

  it('refuses a command that recorded no audit event, and rolls it back', async () => {
    const t = await createTestContext();
    const silent = run('silent', async ctx => ctx.tx.insert(exampleNote).values({ organizationId: ctx.organization.id, number: 'N-1', title: 'Unaudited' }));
    await expect(silent(t.ctx, {})).rejects.toThrow(/without recording an audit event/);
    const count = await t.db.execute(sql`select count(*)::int as n from "huvela"."example_note" where organization_id = ${t.organization.id}`);
    expect((count as unknown as { rows: { n: number }[] }).rows[0]!.n).toBe(0);
  });

  it('accepts an event recorded by a command called inside the command', async () => {
    const t = await createTestContext();
    const outer = run('outer', async ctx => createNote(ctx, { title: 'Nested' }));
    await expectAuditEvent(t, { action: 'example.note.created', subject: { kind: noteKind }, actor: { kind: 'user' } }, () => outer(t.ctx, {}));
    expect((await auditEventsOf(t)).map(event => event.operation)).toEqual(['test.outer']);
  });

  it('does not apply to a query', async () => {
    const t = await createTestContext();
    const read = defineQuery('test.read', async () => 'read');
    await expect(read(t.ctx, {})).resolves.toBe('read');
  });

  it('lets kernel bookkeeping commit without an event, when it states why', async () => {
    const t = await createTestContext();
    const bookkeeping = run('bookkeeping', async ctx => exemptFromAudit(ctx, { reason: 'delivery progress only' }));
    await expect(bookkeeping(t.ctx, {})).resolves.toBeUndefined();
    const noReason = run('noReason', async ctx => exemptFromAudit(ctx, { reason: ' ' }));
    await expect(noReason(t.ctx, {})).rejects.toThrow(/reason/);
  });
});

describe('an audit event', () => {
  it('records the actor, action, subject, reason, correlation id and changed fields', async () => {
    const t = await createTestContext({ user: { id: 'user-ana' } });
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    await expectAuditEvent(t, {
      action: 'example.note.renamed',
      subject: { kind: 'example_note', id: note.id },
      actor: { kind: 'user', id: 'user-ana' },
      changed: [{ field: 'example_note.title', from: 'Holiday plan', to: 'Holiday plan 2027' }],
    }, () => renameNote(t.ctx, { id: note.id, title: 'Holiday plan 2027' }));
    const [created, renamed] = await auditEventsOf(t);
    expect(created).toMatchObject({ action: 'example.note.created', operation: 'example.createNote', changed: [] });
    expect(renamed!.correlationId).toBe(t.ctx.correlationId);
  });

  it('records a machine principal and the user it acted for', async () => {
    const t = await createTestContext({ machine: { id: 'key-1', label: 'Payroll import', actsAsUserId: 'user-ana' } });
    await run('byMachine', ctx => recordTestAuditEvent(ctx))(t.ctx, {});
    const [row] = await t.db.select().from(auditEvent).where(sql`${auditEvent.organizationId} = ${t.organization.id}`);
    expect(row).toMatchObject({ actorKind: 'machine', actorId: 'key-1', actorLabel: 'Payroll import', actsAsUserId: 'user-ana' });
  });

  it('names a sensitive field without its value, and refuses its value', async () => {
    const t = await createTestContext();
    const id = newId();
    const record = (fields: Parameters<typeof recordAuditEvent>[1]['changes']) => run('salary', ctx => recordAuditEvent(ctx, {
      action: 'test.salary.changed', subject, reason: 'Annual review', changes: fields,
    }))(t.ctx, {});
    await expectAuditEvent(t, {
      action: 'test.salary.changed',
      reason: 'Annual review',
      changed: [{ field: 'audit_test_salary.base_amount' }, { field: 'audit_test_salary.social_name', to: 'Ana' }],
    }, () => record([{ table: salaryNote, id, fields: [salaryNote.baseAmount, { column: salaryNote.socialName, to: 'Ana' }] }]));
    await expect(record([{ table: salaryNote, id, fields: [{ column: salaryNote.baseAmount, from: '4800.00', to: '5000.00' }] }]))
      .rejects.toThrow(/never holds values of audit_test_salary.base_amount \(compensation\)/);
    await expect(record([{ table: salaryNote, id, fields: [exampleNote.title] }])).rejects.toThrow(/not a column of audit_test_salary/);
  });

  it('refuses an unregistered subject kind and a malformed action', async () => {
    const t = await createTestContext();
    const id = newId();
    await expect(run('badKind', ctx => recordAuditEvent(ctx, { action: 'test.thing.done', subject: { kind: 'nobody_registered', id } }))(t.ctx, {}))
      .rejects.toMatchObject({ code: 'invalid_input' });
    await expect(run('badAction', ctx => recordAuditEvent(ctx, { action: 'done', subject }))(t.ctx, {})).rejects.toThrow(TypeError);
  });

  it('cannot be recorded from a query', async () => {
    const t = await createTestContext();
    const sneaky = defineQuery('test.sneakyAudit', async ctx => recordAuditEvent(ctx as CommandContext, { action: 'test.thing.done', subject }));
    await expect(sneaky(t.ctx, {})).rejects.toThrow(/inside a command/);
  });
});

describe('the access log', () => {
  const grantId = deterministicId('test', 'grant');

  it('writes one entry per sensitive class returned, with the subjects, and none for other classes', async () => {
    const t = await createTestContext();
    const people = [newId(), newId()];
    const read = defineQuery('test.readSalaries', async ctx => writeAccessLog(ctx, {
      allowedBy: { grantId },
      access: 'read',
      dataClasses: ['directory', 'compensation', 'payroll_financial'],
      subjects: { kind: testSubjectKind, ids: people, personIds: people },
    }));
    expect(await read(t.ctx, {})).toBe(2);
    const rows = await t.db.select().from(accessLog).where(sql`${accessLog.organizationId} = ${t.organization.id}`);
    expect(rows.map(row => row.dataClass).sort()).toEqual(['compensation', 'payroll_financial']);
    expect(rows[0]).toMatchObject({
      actorKind: 'user', grantId, rule: null, entryPoint: 'test.readSalaries', access: 'read', subjectIds: people, personIds: people, subjectCount: 2,
    });
    const directory = defineQuery('test.readNames', async ctx => writeAccessLog(ctx, {
      allowedBy: { grantId }, access: 'read', dataClasses: ['directory'], subjects: { kind: testSubjectKind, ids: people },
    }));
    expect(await directory(t.ctx, {})).toBe(0);
  });

  it('keeps the count and the query of a long list, and the rule when no Grant allowed it', async () => {
    const t = await createTestContext();
    const ids = Array.from({ length: 150 }, () => newId());
    const exportAll = defineQuery('test.exportAll', async ctx => writeAccessLog(ctx, {
      allowedBy: { rule: 'access.break_glass' },
      access: 'export',
      dataClasses: ['health_occupational'],
      subjects: { kind: testSubjectKind, ids, query: { establishmentId: deterministicId('test', 'plant'), active: true } },
      entryPoint: 'test.healthExport',
    }));
    await exportAll(t.ctx, {});
    const [row] = await t.db.select().from(accessLog).where(sql`${accessLog.organizationId} = ${t.organization.id}`);
    expect(row).toMatchObject({ grantId: null, rule: 'access.break_glass', subjectIds: null, subjectCount: 150, entryPoint: 'test.healthExport' });
    expect(row!.query).toMatchObject({ active: true });
  });
});

describe('the immutable tables', () => {
  const tables = { audit_event: auditEvent, access_log: accessLog, evidence_chain_entry: evidenceChainEntry } as const;

  async function arrange(t: TestContext) {
    await createNote(t.ctx, { title: 'Holiday plan' });
    await defineQuery('test.logRead', async ctx => writeAccessLog(ctx, {
      allowedBy: { grantId: deterministicId('test', 'grant') }, access: 'read', dataClasses: ['compensation'], subjects: { kind: testSubjectKind, ids: [newId()] },
    }))(t.ctx, {});
  }

  it.each(Object.keys(tables))('%s refuses an update, a delete and a truncate', async (name) => {
    const t = await createTestContext();
    await arrange(t);
    await expectImmutable(t, tables[name as keyof typeof tables]);
    const table = sql.raw(`"huvela"."${name}"`);
    const where = sql`where organization_id = ${t.organization.id}`;
    await expectRefusedAsImmutable(t.db.execute(sql`update ${table} set created_at = now() ${where}`));
    await expectRefusedAsImmutable(t.db.execute(sql`delete from ${table} ${where}`));
    await expectRefusedAsImmutable(t.db.execute(sql`truncate ${table}`));
  });

  it.each(Object.keys(tables))('%s accepts the same statements on the disposal path, for its own Organization only', async (name) => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    await arrange(t);
    await arrange(other);
    const table = sql.raw(`"huvela"."${name}"`);
    const dispose = (statement: ReturnType<typeof sql>) => run('dispose', async (ctx) => {
      await recordTestAuditEvent(ctx, 'test.disposal.executed');
      await underDisposal(ctx, tx => tx.execute(statement));
    })(t.ctx, {});
    await dispose(sql`update ${table} set created_at = now() where organization_id = ${t.organization.id}`);
    await expectRefusedAsImmutable(dispose(sql`update ${table} set organization_id = ${other.organization.id} where organization_id = ${t.organization.id}`));
    await expectRefusedAsImmutable(dispose(sql`delete from ${table} where organization_id = ${other.organization.id}`));
    await dispose(sql`delete from ${table} where organization_id = ${t.organization.id} and created_at < now()`);
  });

  it('are protected again once the disposal work is over', async () => {
    const t = await createTestContext();
    await arrange(t);
    const afterwards = run('afterwards', async (ctx) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, async () => undefined);
      await ctx.tx.execute(sql`delete from "huvela"."access_log" where organization_id = ${ctx.organization.id}`);
    });
    await expectRefusedAsImmutable(afterwards(t.ctx, {}));
    const failing = run('failingDisposal', async (ctx) => {
      await recordTestAuditEvent(ctx);
      await underDisposal(ctx, async () => {
        throw new Error('stop');
      }).catch(() => undefined);
      await ctx.tx.execute(sql`delete from "huvela"."access_log" where organization_id = ${ctx.organization.id}`);
    });
    await expectRefusedAsImmutable(failing(t.ctx, {}));
  });
});

describe('the evidence chain', () => {
  const hashOf = (n: number) => n.toString(16).padStart(64, '0');

  async function seeded(t: TestContext) {
    const note = await createNote(t.ctx, { title: 'Holiday plan' });
    await renameNote(t.ctx, { id: note.id, title: 'Holiday plan 2027' });
    const punchId = newId();
    await run('punch', async (ctx) => {
      await ctx.tx.insert(punch).values({ id: punchId, organizationId: ctx.organization.id, personId: deterministicId('test', 'person'), payload: '08:02' });
      await recordTestAuditEvent(ctx, 'test.punch.recorded');
      return appendEvidence(ctx, { source: 'test.punch', id: punchId, contentHash: hashOf(1) });
    })(t.ctx, {});
    return { punchId };
  }

  it('covers every audit event and every piece of Evidence, and verifies', async () => {
    const t = await createTestContext();
    await seeded(t);
    const verdict = await verifyEvidenceChain(t.ctx, {});
    expect(verdict).toMatchObject({ valid: true, checked: 4, head: { sequence: 4 } });
    expect(await verifyEvidenceChain(t.ctx, { from: 2, to: 3 })).toMatchObject({ valid: true, checked: 2 });
  });

  it('is kept per Organization', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    await seeded(t);
    await createNote(other.ctx, { title: 'Theirs' });
    expect(await verifyEvidenceChain(other.ctx, {})).toMatchObject({ valid: true, checked: 1, head: { sequence: 1 } });
  });

  it('detects a broken link', async () => {
    const t = await createTestContext();
    await seeded(t);
    await tamper(t, sql`update "huvela"."evidence_chain_entry" set content_hash = ${hashOf(2)} where organization_id = ${t.organization.id} and sequence = 4`);
    expect(await verifyEvidenceChain(t.ctx, {})).toEqual({ valid: false, sequence: 4, problem: 'link_broken' });
  });

  it('detects a missing entry and a changed audit event', async () => {
    const t = await createTestContext();
    await seeded(t);
    await tamper(t, sql`update "huvela"."audit_event" set reason = 'Edited later' where organization_id = ${t.organization.id} and action = 'example.note.renamed'`);
    expect(await verifyEvidenceChain(t.ctx, {})).toEqual({ valid: false, sequence: 2, problem: 'content_changed' });
    await tamper(t, sql`delete from "huvela"."evidence_chain_entry" where organization_id = ${t.organization.id} and sequence = 3`);
    expect(await verifyEvidenceChain(t.ctx, {})).toEqual({ valid: false, sequence: 3, problem: 'entry_missing' });
  });

  it('stays verifiable after a whole Evidence row and an audit event are disposed of at the end of retention', async () => {
    const t = await createTestContext();
    const { punchId } = await seeded(t);
    await run('disposePunch', async (ctx) => {
      await recordTestAuditEvent(ctx, 'test.disposal.executed');
      await underDisposal(ctx, async (tx) => {
        await tx.execute(sql`delete from "huvela"."audit_test_punch" where organization_id = ${ctx.organization.id} and id = ${punchId}`);
        await tx.execute(sql`delete from "huvela"."audit_event" where organization_id = ${ctx.organization.id} and action = 'example.note.created'`);
      });
    })(t.ctx, {});
    expect(await verifyEvidenceChain(t.ctx, {})).toMatchObject({ valid: true, checked: 5 });
  });

  it('protects Evidence tables made immutable by a migration', async () => {
    const t = await createTestContext();
    const { punchId } = await seeded(t);
    await expectImmutable(t, punch);
    await expectRefusedAsImmutable(t.db.execute(sql`update "huvela"."audit_test_punch" set payload = '07:58' where id = ${punchId}`));
  });

  it('refuses a malformed content hash and the audit source', async () => {
    const t = await createTestContext();
    const id: Id = newId();
    const append = (input: Parameters<typeof appendEvidence>[1]) => run('append', async (ctx) => {
      await recordTestAuditEvent(ctx);
      return appendEvidence(ctx, input);
    })(t.ctx, {});
    await expect(append({ source: 'test.punch', id, contentHash: 'not-a-hash' })).rejects.toThrow(/SHA-256/);
    await expect(append({ source: 'audit.event', id, contentHash: hashOf(1) })).rejects.toThrow(/audit module itself/);
  });
});

describe('the Processing Registry declaration', () => {
  it('lists the audit events and the access log, which are personal data', () => {
    expect(privacy.map(item => [item.activity, item.tables])).toEqual([['audit.events', [auditEvent]], ['audit.access_log', [accessLog]]]);
    for (const item of privacy) expect(item.dataClasses.length).toBeGreaterThan(0);
  });

  it('exports what the logs hold about a Person', async () => {
    const t = await createTestContext();
    const personId = newId();
    await run('aboutPerson', ctx => recordAuditEvent(ctx, { action: 'test.person.changed', subject: { ...subject, personId } }))(t.ctx, {});
    await defineQuery('test.readPerson', async ctx => writeAccessLog(ctx, {
      allowedBy: { rule: 'access.self' }, access: 'read', dataClasses: ['compensation'], subjects: { kind: testSubjectKind, ids: [personId], personIds: [personId] },
    }))(t.ctx, {});
    const exported = await defineQuery('test.export', async ctx => Promise.all(privacy.map(item => item.export(ctx, personId))))(t.ctx, {});
    expect(exported[0]).toMatchObject([{ action: 'test.person.changed' }]);
    expect(exported[1]).toMatchObject([{ dataClass: 'compensation', entryPoint: 'test.readPerson' }]);
  });
});
