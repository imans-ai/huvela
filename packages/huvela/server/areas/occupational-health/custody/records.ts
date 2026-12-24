import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { getExternalParty, relationshipsOf } from '../../people';
import { CONFIGURE, mayRead, refuse, requirePermission, SELF, tenant } from '../exams/store';
import { ohealthCustody as table } from './schema';

export const custodyKind = defineSubjectKind('occupational_medical_custody');
const text = z.string().trim().min(1).max(200);
export const custodyInput = z.object({ legalEntityId: Id.schema, id: Id.schema.optional(),
  custodian: z.discriminatedUnion('kind', [z.object({ kind: z.literal('clinic'), clinicId: Id.schema }), z.object({ kind: z.literal('physician'), name: text })]),
  contact: text, from: LocalDate.schema, to: LocalDate.schema.nullable(), successor: text.nullable(), handoverId: Id.schema.nullable(),
});

async function configure(ctx: OperationContext, legalEntityId: Id) {
  requirePermission(ctx, CONFIGURE);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: CONFIGURE, subject: { personId: null, legalEntityId }, classes: [] });
}

const atEntity = (ctx: OperationContext, legalEntityId: Id) => and(tenant(ctx, table), eq(table.legalEntityId, legalEntityId));

export const custodySettings = defineQuery('occupational-health.custodySettings', async (ctx, input: { legalEntityId: Id }) => {
  await configure(ctx, input.legalEntityId);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  return { items: (await ctx.tx.select().from(table).where(atEntity(ctx, input.legalEntityId)).orderBy(asc(table.from)))
    .map(({ organizationId: _, ...row }) => row) };
});

export const recordCustody = defineCommand('occupational-health.recordCustody', async (ctx, raw: z.infer<typeof custodyInput>) => {
  const { legalEntityId, id, custodian, ...fields } = custodyInput.parse(raw);
  await configure(ctx, legalEntityId);
  await getLegalEntity(ctx, { id: legalEntityId });
  if (fields.to && fields.to <= fields.from) refuse('custody_dates', 'invalid_input');
  const clinic = custodian.kind === 'clinic' ? await getExternalParty(ctx, { partyId: custodian.clinicId }) : null;
  if (clinic && (!clinic.roles.includes('occupational_clinic') || clinic.archived)) refuse('occupational_clinic_required', 'invalid_input');
  if (fields.handoverId) {
    const document = await getDocument(ctx, { id: fields.handoverId });
    if (document.legalEntityId !== legalEntityId || document.personId || document.relationshipId || document.dataClass === 'health_clinical') refuse('custody_handover', 'invalid_input');
  }
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ohealth.custody:${ctx.organization.id}:${legalEntityId}`}, 0))`);
  const records = await ctx.tx.select().from(table).where(atEntity(ctx, legalEntityId));
  const old = id ? records.find(row => row.id === id) : undefined;
  if (id && !old) throw new HuvelaError('not_found');
  ctx.expectVersion(old?.version ?? 0);
  if (records.some(row => row.id !== id && (!row.to || fields.from < row.to) && (!fields.to || row.from < fields.to))) refuse('custody_period_overlap', 'invalid_input');
  const values = { ...fields, clinicId: clinic?.id ?? null, custodian: custodian.kind === 'physician' ? custodian.name : clinic!.name, version: (old?.version ?? 0) + 1 };
  const [row] = old
    ? await ctx.tx.update(table).set(values).where(and(atEntity(ctx, legalEntityId), eq(table.id, old.id))).returning()
    : await ctx.tx.insert(table).values({ ...values, organizationId: ctx.organization.id, legalEntityId }).returning();
  await recordAuditEvent(ctx, { action: 'occupational-health.custody.recorded', subject: { kind: custodyKind, id: row!.id, legalEntityId },
    changes: [{ table, id: row!.id, fields: [table.custodian, table.contact, table.from, table.to, table.successor, table.handoverId] }] });
  return { id: row!.id, version: row!.version };
});

/** A worker or former worker sees only custody periods overlapping their own relationship. */
export const custodyFor = defineQuery('occupational-health.custodyFor', async (ctx, input: { relationshipId: Id }) => {
  requirePermission(ctx, SELF);
  const personId = await linkedPersonOf(ctx);
  if (!personId) return [];
  const relationship = (await relationshipsOf(ctx, { personId })).find(row => row.id === input.relationshipId && row.recordState !== 'cancelled' && row.recordState !== 'draft');
  if (!relationship || !await mayRead(ctx, { personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId }, SELF)) return [];
  const rows = await ctx.tx.select().from(table).where(atEntity(ctx, relationship.legalEntityId)).orderBy(asc(table.from));
  return rows.filter(row => (!row.to || relationship.start < row.to) && (!relationship.end || row.from <= relationship.end))
    .map(({ id, custodian, contact, successor, from, to }) => ({ id, custodian, contact, successor, from, to }));
});
