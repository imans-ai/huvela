/**
 * A sample entity for the access tests: a test-only table of records about Persons and their
 * relationships, with fields of several Data Classes, and an entry point written the way an area
 * writes one, every read and write going through the access module. The shared matrix runs every
 * case kind against its routes.
 */
import { and, eq } from 'drizzle-orm';
import { boolean, text } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { classified, idColumn, tenantTable } from '../../../server/db/schema/columns';
import { authorize, readWithAccess } from '../../../server/kernel/access';
import { recordAuditEvent } from '../../../server/kernel/audit';
import { HuvelaError } from '../../../server/kernel/errors';
import { type OperationContext, defineHuvelaRoute, defineCommand, defineQuery } from '../../../server/kernel/http';
import { Id, newId } from '../../../server/kernel/ids';
import { testSubjectKind } from '../../support';

export const accessSampleRecord = tenantTable('access_sample_record', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id'),
  name: classified(text('name').notNull(), 'directory'),
  salary: classified(text('salary'), 'compensation'),
  diagnosis: classified(text('diagnosis'), 'health_clinical'),
  /** Restricted classes: a court-ordered deduction, a planned raise, a potential rating. */
  deduction: classified(text('deduction'), 'payroll_restricted'),
  proposal: classified(text('proposal'), 'compensation_planning'),
  potential: classified(text('potential'), 'talent'),
  /** A Voluntary Self-identification: readable by its subject only. */
  selfOnly: boolean('self_only').notNull().default(false),
  /** A retained-restricted record: read only with a reason. */
  retained: boolean('retained').notNull().default(false),
});

export interface SampleInput {
  readonly personId: Id;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
  readonly name: string;
  readonly salary?: string | null;
  readonly diagnosis?: string | null;
  readonly deduction?: string | null;
  readonly proposal?: string | null;
  readonly potential?: string | null;
  readonly selfOnly?: boolean;
  readonly retained?: boolean;
}

const subject = {
  person: accessSampleRecord.personId,
  relationship: accessSampleRecord.relationshipId,
  legalEntity: accessSampleRecord.legalEntityId,
};

const classesOf = (input: Partial<SampleInput>) => [
  ...(input.name === undefined ? [] : ['directory' as const]),
  ...(input.salary ? ['compensation' as const] : []),
  ...(input.diagnosis ? ['health_clinical' as const] : []),
  ...(input.deduction ? ['payroll_restricted' as const] : []),
  ...(input.proposal ? ['compensation_planning' as const] : []),
  ...(input.potential ? ['talent' as const] : []),
];

export const createRecord = defineCommand('sample.createRecord', async (ctx, input: SampleInput) => {
  await authorize(ctx, {
    capability: 'huvela.people.manage',
    subject: { personId: input.personId, relationshipId: input.relationshipId ?? null, legalEntityId: input.legalEntityId ?? null },
    classes: classesOf(input),
  });
  const id = newId();
  await ctx.tx.insert(accessSampleRecord).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    relationshipId: input.relationshipId ?? null,
    legalEntityId: input.legalEntityId ?? null,
    name: input.name,
    salary: input.salary ?? null,
    diagnosis: input.diagnosis ?? null,
    deduction: input.deduction ?? null,
    proposal: input.proposal ?? null,
    potential: input.potential ?? null,
    selfOnly: input.selfOnly ?? false,
    retained: input.retained ?? false,
  });
  await recordAuditEvent(ctx, { action: 'sample.record.created', subject: { kind: testSubjectKind, id } });
  return { id };
});

export const renameRecord = defineCommand('sample.renameRecord', async (ctx, input: { id: Id; name: string }) => {
  const [row] = await ctx.tx.select().from(accessSampleRecord).where(and(eq(accessSampleRecord.organizationId, ctx.organization.id), eq(accessSampleRecord.id, input.id)));
  if (!row) throw new HuvelaError('not_found');
  await authorize(ctx, { capability: 'huvela.people.manage', subject: { personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId }, classes: ['directory'] });
  await ctx.tx.update(accessSampleRecord).set({ name: input.name }).where(eq(accessSampleRecord.id, row.id));
  await recordAuditEvent(ctx, { action: 'sample.record.renamed', subject: { kind: testSubjectKind, id: row.id } });
  return { id: row.id };
});

/** Self-only records are read through self-service; retained ones need the Grant naming `retained_read`. */
function capabilityOf(options: { selfOnly?: boolean; retained?: boolean; purpose?: 'read' | 'export' }) {
  if (options.selfOnly) return 'huvela.self.use';
  if (options.retained) return 'huvela.people.retained_read';
  return options.purpose === 'export' ? 'huvela.people.export' : 'huvela.people.view';
}

function read(ctx: OperationContext, options: { id?: Id; selfOnly?: boolean; retained?: boolean; reason?: string | null; purpose?: 'read' | 'export' }) {
  return readWithAccess(ctx, {
    capability: capabilityOf(options),
    subjectKind: testSubjectKind,
    subject,
    tables: accessSampleRecord,
    selfOnly: options.selfOnly,
    reason: options.reason,
    requireReason: options.retained,
    purpose: options.purpose,
    query: ({ where, select }) => ctx.tx.select({
      id: accessSampleRecord.id,
      personId: accessSampleRecord.personId,
      relationshipId: accessSampleRecord.relationshipId,
      name: accessSampleRecord.name,
      salary: accessSampleRecord.salary,
      diagnosis: accessSampleRecord.diagnosis,
      deduction: accessSampleRecord.deduction,
      proposal: accessSampleRecord.proposal,
      potential: accessSampleRecord.potential,
      ...select,
    }).from(accessSampleRecord).where(and(
      eq(accessSampleRecord.organizationId, ctx.organization.id),
      eq(accessSampleRecord.selfOnly, options.selfOnly ?? false),
      eq(accessSampleRecord.retained, options.retained ?? false),
      options.id ? eq(accessSampleRecord.id, options.id) : undefined,
      where,
    )),
  });
}

export const listRecords = defineQuery('sample.records', async (ctx, _input: Record<string, never>) => ({ items: await read(ctx, {}) }));

export const exportRecords = defineQuery('sample.exportRecords', async (ctx, _input: Record<string, never>) => ({ items: await read(ctx, { purpose: 'export' }) }));

async function one(ctx: OperationContext, options: Parameters<typeof read>[1]) {
  const [row] = await read(ctx, options);
  if (!row) throw new HuvelaError('not_found');
  return row;
}

export const getRecord = defineQuery('sample.record', async (ctx, input: { id: Id }) => one(ctx, { id: input.id }));

export const getSelfRecord = defineQuery('sample.selfRecord', async (ctx, input: { id: Id }) => one(ctx, { id: input.id, selfOnly: true }));

export const getRetainedRecord = defineQuery('sample.retainedRecord', async (ctx, input: { id: Id; reason?: string }) =>
  one(ctx, { id: input.id, retained: true, reason: input.reason ?? null }),
);

const byId = z.object({ id: Id.schema });

export const listRoute = defineHuvelaRoute({ permission: 'huvela.people.view', input: z.object({}), operation: listRecords });
export const getRoute = defineHuvelaRoute({ permission: 'huvela.people.view', input: byId, operation: getRecord });
export const selfRoute = defineHuvelaRoute({ permission: 'huvela.self.use', input: byId, operation: getSelfRecord });
export const retainedRoute = defineHuvelaRoute({ permission: 'huvela.people.retained_read', input: byId.extend({ reason: z.string().optional() }), operation: getRetainedRecord });
export const renameRoute = defineHuvelaRoute({ permission: 'huvela.people.manage', input: byId.extend({ name: z.string() }), operation: renameRecord });
