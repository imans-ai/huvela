import { createHash } from 'node:crypto';
import { and, desc, eq, getTableColumns, gte, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { acceptanceEvidence } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, deterministicId } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { myPersonalData } from '../../people';
import { SELF, VIEW, refuse, transportKind } from '../shared';
import { prepareBenefitSignature, signedBenefitReference } from '../signatures';
import { benefitsTransportDeclaration as d } from './schema';

export const transportDeclarationInput = z.object({
  relationshipId: Id.schema,
  from: LocalDate.schema,
  state: z.enum(['uses', 'waives']),
  addressId: Id.schema.optional(),
  lines: z.array(z.strictObject({ operator: z.string().trim().min(1).max(120), fare: z.string().regex(/^\d{1,6}(?:\.\d{1,4})?$/), trips: z.number().int().min(1).max(20) })).max(20),
  presentialDays: z.array(z.number().int().min(1).max(7)).max(7),
}).refine(value => new Set(value.presentialDays).size === value.presentialDays.length
  && (value.state === 'uses' ? !!value.addressId && value.lines.length > 0 && value.presentialDays.length > 0 : !value.addressId && value.lines.length === 0 && value.presentialDays.length === 0));

const shape = transportDeclarationInput;
type Terms = z.output<typeof shape>;
type Declaration = typeof d.$inferSelect;

/** Acceptance's agreed value must cover the exact dated declaration. */
export function transportDeclarationReference(input: Terms): string {
  const parsed = shape.safeParse(input);
  if (!parsed.success) throw refuse('invalid_input', 'invalid_transport_declaration');
  return `benefits.transport:${createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex')}`;
}

export async function transportOn(ctx: OperationContext, relationshipId: Id, date: LocalDate): Promise<Declaration | undefined> {
  const [row] = await ctx.tx.select().from(d).where(and(eq(d.organizationId, ctx.organization.id), eq(d.relationshipId, relationshipId), lte(d.from, date)))
    .orderBy(desc(d.from)).limit(1);
  return row;
}

async function writeDeclaration(ctx: CommandContext, input: Terms & { acceptanceId: Id }): Promise<Declaration> {
  const parsed = shape.safeParse(input);
  if (!parsed.success) throw refuse('invalid_input', 'invalid_transport_declaration');
  const { relationshipId, from, state, addressId, lines, presentialDays } = parsed.data;
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: from });
  if (!facts) throw refuse('not_found', 'relationship_not_found');
  const { personId, legalEntityId } = facts;
  await authorize(ctx, { capability: SELF, selfOnly: true, subject: { personId, relationshipId, legalEntityId }, classes: ['personal_identity', 'payroll_financial'] });
  const proof = await acceptanceEvidence(ctx, { acceptanceId: input.acceptanceId });
  if (proof.personId !== personId || proof.onBehalfId !== null || proof.level === 'acknowledgement' || proof.agreedValue !== transportDeclarationReference(parsed.data)) {
    throw refuse('domain_rule_violated', 'transport_acceptance_mismatch');
  }
  const [saved] = await ctx.tx.insert(d).values({ organizationId: ctx.organization.id, legalEntityId, personId, relationshipId, from, state,
    addressId: addressId ?? null, lines, presentialDays, acceptanceId: proof.id }).onConflictDoNothing().returning();
  if (!saved) throw refuse('version_conflict', 'transport_declaration_exists');
  await recordAuditEvent(ctx, { action: 'benefits.transport_declaration.saved', subject: { kind: transportKind, id: saved.id, personId, legalEntityId, employmentRelationshipId: relationshipId },
    changes: [{ table: d, id: saved.id, fields: [d.from, d.state, d.acceptanceId] }] });
  return saved;
}

export const saveTransportDeclaration = defineCommand('benefits.saveTransportDeclaration', writeDeclaration);

export async function myTransportAddress(ctx: OperationContext) {
  if (!ctx.can('huvela.self.use')) return null;
  const data = await myPersonalData(ctx, {}).catch((error: unknown) => {
    if (error instanceof Error && 'code' in error && ['no_access', 'domain_rule_violated'].includes(String(error.code))) return null;
    throw error;
  });
  const address = data?.addresses?.find(row => row.type === 'residential');
  if (!address || !data) return null;
  const label = [address.line1, address.line2, address.district, address.city, address.region, address.postalCode].filter(Boolean).join(', ');
  return { id: deterministicId('benefits.transport.address', JSON.stringify([data.personId, address.since, label, address.country])), label };
}

export const submitMyTransportDeclaration = defineCommand('benefits.submitMyTransportDeclaration', async (ctx, input: Terms) => {
  const reference = transportDeclarationReference(input);
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.from });
  if (!facts) throw refuse('not_found', 'relationship_not_found');
  await authorize(ctx, { capability: SELF, selfOnly: true, subject: {
    personId: facts.personId, relationshipId: facts.relationshipId, legalEntityId: facts.legalEntityId,
  }, classes: ['personal_identity', 'payroll_financial'] });
  const address = input.state === 'uses' ? await myTransportAddress(ctx) : null;
  if (input.state === 'uses' && address?.id !== input.addressId) throw refuse('version_conflict', 'transport_address_changed');
  const acceptanceId = await signedBenefitReference(ctx, reference);
  if (acceptanceId) return { state: 'saved' as const, id: (await writeDeclaration(ctx, { ...input, acceptanceId })).id };
  const request = await prepareBenefitSignature(ctx, { relationshipId: input.relationshipId, personId: facts.personId, reference,
    title: 'Transport declaration / Declaração de transporte / Declaración de transporte',
    dataClass: 'personal_identity',
    text: [`${input.from} — ${input.state === 'uses' ? 'Use / Utilizo / Uso' : 'Waive / Dispenso / Renuncio'}`,
      ...(address ? [`Address / Endereço / Dirección: ${address.label}`] : []),
      ...(input.presentialDays.length ? [`On-site days (Mon=1) / Dias presenciais (seg=1) / Días presenciales (lun=1): ${input.presentialDays.join(', ')}`] : []),
      ...input.lines.map(line => `${line.operator} — ${line.fare} × ${line.trips}`)],
  });
  await recordAuditEvent(ctx, { action: 'benefits.transport_declaration.signature_requested', subject: {
    kind: transportKind, id: request.requestId, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: input.relationshipId,
  } });
  return { state: 'pending_signature' as const, id: request.requestId };
});
export const waive = defineCommand('benefits.waive', async (ctx, input: Pick<Declaration, 'relationshipId' | 'from' | 'acceptanceId'>) =>
  writeDeclaration(ctx, { ...input, state: 'waives', lines: [], presentialDays: [] }));

export const transportDeclarations = defineQuery('benefits.transportDeclarations', async (ctx, input: { relationshipId: Id; self?: boolean }) =>
  readWithAccess(ctx, { capability: input.self ? SELF : VIEW, selfOnly: input.self ?? false, subjectKind: transportKind,
    subject: { person: d.personId, relationship: d.relationshipId, legalEntity: d.legalEntityId }, tables: d,
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(d), ...select }).from(d)
      .where(and(eq(d.organizationId, ctx.organization.id), eq(d.relationshipId, input.relationshipId), where)).orderBy(desc(d.from)).limit(100) }));

/** The previously accepted declaration remains in force. A replacement must be signed separately. */
export async function onTransportContextChanged(ctx: CommandContext, relationshipId: Id, effectiveDate: LocalDate): Promise<void> {
  const row = await transportOn(ctx, relationshipId, effectiveDate);
  if (!row) return;
  const updated = await ctx.tx.update(d).set({ staleSince: effectiveDate })
    .where(and(eq(d.organizationId, ctx.organization.id), eq(d.id, row.id), lte(d.from, effectiveDate),
      row.staleSince ? gte(d.staleSince, LocalDate.addDays(effectiveDate, 1)) : isNull(d.staleSince))).returning({ id: d.id });
  if (updated.length === 0) return;
  await recordAuditEvent(ctx, { action: 'benefits.transport_declaration.stale', subject: { kind: transportKind, id: row.id, personId: row.personId,
    legalEntityId: row.legalEntityId, employmentRelationshipId: relationshipId }, changes: [{ table: d, id: row.id, fields: [d.staleSince] }] });
}
