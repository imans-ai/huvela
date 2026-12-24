import { and, eq } from 'drizzle-orm';
import { getDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { getExternalParty } from '../../people';
import { DOCUMENTS } from '../exposure/model';
import { audit, permission, required, rule, tenant } from '../exposure/store';
import { safetyProfessional, safetyTechnicalDocument } from './schema';

export const saveProfessional = defineCommand('safety.saveProfessional', async (ctx, input: {
  id?: Id; name: string; council: string; jurisdiction: string; number: string; speciality?: string; externalPartyId?: Id; from: LocalDate; to?: LocalDate; evidenceId?: Id; verified?: boolean;
}) => {
  permission(ctx, DOCUMENTS);
  if (![input.name, input.council, input.jurisdiction, input.number].every(text => text.trim()) || (input.to && input.to <= input.from)) rule('invalid_professional', 'invalid_input');
  if (input.externalPartyId) {
    const party = await getExternalParty(ctx, { partyId: input.externalPartyId });
    if (party.archived || !party.roles.includes('safety_consultancy')) rule('safety_consultancy_required');
  }
  if (input.evidenceId) await getDocument(ctx, { id: input.evidenceId });
  const t = safetyProfessional;
  const where = input.id ? and(tenant(ctx, t), eq(t.id, input.id)) : undefined;
  const previous = where ? required((await ctx.tx.select().from(t).where(where).for('update'))[0], 'professional') : null;
  ctx.expectVersion(previous?.version ?? 0);
  const value = { name: input.name.trim(), council: input.council.trim(), jurisdiction: input.jurisdiction.trim(), number: input.number.trim(), speciality: input.speciality ?? null, externalPartyId: input.externalPartyId ?? null, from: input.from, to: input.to ?? null, evidenceId: input.evidenceId ?? null, verified: input.verified ?? false, version: (previous?.version ?? 0) + 1 };
  const [row] = where ? await ctx.tx.update(t).set(value).where(where).returning() : await ctx.tx.insert(t).values({ ...value, organizationId: ctx.organization.id }).returning();
  await audit(ctx, 'professional.saved', row!.id);
  return row!;
});

export const saveTechnicalDocument = defineCommand('safety.saveTechnicalDocument', async (ctx, input: {
  type: string; legalEntityId: Id; establishmentIds: Id[]; professionalId: Id; documentId: Id; documentVersionId: Id; issuedOn: LocalDate; effectiveFrom: LocalDate;
  reviewBy?: LocalDate; signatureForm: string; audience: 'covered_workers' | 'committee' | 'staff' | 'restricted'; supersedes?: Id;
}) => {
  permission(ctx, DOCUMENTS);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const document = await getDocument(ctx, { id: input.documentId });
  if (document.legalEntityId !== input.legalEntityId || document.personId || document.relationshipId || document.dataClass.startsWith('health_')) rule('technical_document_scope');
  if (!document.versions.some(version => version.id === input.documentVersionId && version.issuedAt)) rule('technical_document_not_issued');
  const p = safetyProfessional;
  const signer = required((await ctx.tx.select().from(p).where(and(tenant(ctx, p), eq(p.id, input.professionalId))))[0], 'professional');
  if (signer.from > input.issuedOn || (signer.to && signer.to <= input.issuedOn)) rule('professional_not_in_force');
  if (!input.type.trim() || !input.signatureForm.trim() || (input.reviewBy && input.reviewBy < input.effectiveFrom)) rule('invalid_technical_document', 'invalid_input');
  for (const id of input.establishmentIds) if ((await getEstablishment(ctx, { id, on: input.effectiveFrom })).legalEntityId !== input.legalEntityId) rule('technical_document_scope');
  if (input.supersedes) {
    const previous = await technicalSource(ctx, input.supersedes);
    if (previous.legalEntityId !== input.legalEntityId || previous.type !== input.type || previous.effectiveFrom >= input.effectiveFrom) rule('invalid_document_supersession');
  }
  const { id, name, council, jurisdiction, number } = signer;
  const [row] = await ctx.tx.insert(safetyTechnicalDocument).values({ ...input, signer: { id, name, council, jurisdiction, number }, organizationId: ctx.organization.id }).returning();
  await audit(ctx, 'technical_document.recorded', row!.id);
  return row!;
});

export async function technicalSource(ctx: Parameters<typeof permission>[0], id: Id) {
  const t = safetyTechnicalDocument;
  return required((await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id))))[0], 'technical_document');
}

export const technicalRegister = defineQuery('safety.technicalRegister', async (ctx, input: { documentId?: Id }) => {
  permission(ctx, DOCUMENTS);
  const t = safetyTechnicalDocument;
  const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t), input.documentId ? eq(t.id, input.documentId) : undefined)).orderBy(t.effectiveFrom, t.id).limit(200);
  const documents = [];
  for (const row of rows) {
    try {
      const document = await getDocument(ctx, { id: row.documentId });
      documents.push({ id: row.id, title: document.title, effectiveFrom: row.effectiveFrom, reviewBy: row.reviewBy, signer: { name: row.signer.name } });
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || !['no_access', 'no_permission', 'not_found'].includes(error.code)) throw error;
    }
  }
  return {
    documents,
    professionals: await ctx.tx.select().from(safetyProfessional).where(tenant(ctx, safetyProfessional)).orderBy(safetyProfessional.name).limit(200),
  };
});
