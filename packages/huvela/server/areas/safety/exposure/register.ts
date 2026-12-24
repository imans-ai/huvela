import { and, desc, eq } from 'drizzle-orm';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { newId, type Id } from '../../../kernel/ids';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { getDocument } from '../../../kernel/documents';
import { getExternalParty } from '../../people';
import { safetyTechnicalDocument } from '../programmes/schema';
import { dimensions, type Placement } from './domain/exposure';
import { hazardCategories, type Hazard, MANAGE, VIEW } from './model';
import { safetyEnvironment, safetyGroup, safetyGroupVersion, safetyMappingRule } from './schema';
import { audit, groupOf, permission, profileTimeline, required, rule, tenant } from './store';
import { exposureRules, type SocialSecurityConclusion } from './ports';

export const saveEnvironment = defineCommand('safety.saveEnvironment', async (ctx, input: {
  id?: Id; establishmentId: Id; externalPartyId?: Id; name: string; description: string; from: LocalDate; to?: LocalDate | null;
}) => {
  permission(ctx, MANAGE);
  await getEstablishment(ctx, { id: input.establishmentId, on: input.from });
  if (input.externalPartyId) await getExternalParty(ctx, { partyId: input.externalPartyId });
  if (!input.name.trim() || !input.description.trim() || (input.to && input.to <= input.from)) rule('invalid_environment', 'invalid_input');
  const t = safetyEnvironment;
  const where = input.id ? and(tenant(ctx, t), eq(t.id, input.id)) : undefined;
  const old = where ? required((await ctx.tx.select().from(t).where(where).for('update'))[0], 'environment') : null;
  ctx.expectVersion(old?.version ?? 0);
  if (old && old.establishmentId !== input.establishmentId) rule('environment_establishment_fixed');
  const value = { establishmentId: input.establishmentId, externalPartyId: input.externalPartyId ?? null, name: input.name.trim(), description: input.description.trim(), from: input.from, to: input.to ?? null, version: (old?.version ?? 0) + 1 };
  const [row] = where ? await ctx.tx.update(t).set(value).where(where).returning() : await ctx.tx.insert(t).values({ ...value, organizationId: ctx.organization.id }).returning();
  await audit(ctx, 'environment.saved', row!.id);
  return row!;
});

export const saveGroupVersion = defineCommand('safety.saveGroupVersion', async (ctx, input: {
  groupId?: Id; establishmentId: Id; code: string; name: string; activities: string; environmentIds: Id[]; hazards: Hazard[]; technicalDocumentId: Id;
  socialSecurity?: SocialSecurityConclusion;
}) => {
  permission(ctx, MANAGE);
  const source = required((await ctx.tx.select().from(safetyTechnicalDocument).where(and(tenant(ctx, safetyTechnicalDocument), eq(safetyTechnicalDocument.id, input.technicalDocumentId))))[0], 'technical_document');
  const establishment = await getEstablishment(ctx, { id: input.establishmentId, on: source.effectiveFrom });
  if (source.legalEntityId !== establishment.legalEntityId || (source.establishmentIds.length && !source.establishmentIds.includes(establishment.id))) rule('technical_document_scope');
  if (!input.activities.trim() || !input.name.trim() || !/^[a-z0-9][a-z0-9_-]*$/.test(input.code) || !input.environmentIds.length) rule('invalid_exposure_group', 'invalid_input');
  for (const id of input.environmentIds) {
    const [environment] = await ctx.tx.select().from(safetyEnvironment).where(and(tenant(ctx, safetyEnvironment), eq(safetyEnvironment.id, id)));
    if (environment?.establishmentId !== establishment.id) rule('environment_scope');
  }
  const pack = exposureRules(await getLegalEntity(ctx, { id: establishment.legalEntityId }), source.effectiveFrom);
  if (!input.hazards.length || input.hazards.some(h => !h.code.trim() || (h.category === null ? h.code !== pack.absenceCode : !hazardCategories.includes(h.category)))) rule('invalid_hazard', 'invalid_input');
  if (new Set(input.hazards.map(h => h.code)).size !== input.hazards.length) rule('duplicate_hazard', 'invalid_input');
  if (input.hazards.some(h => h.code === pack.absenceCode) && (input.hazards.length !== 1 || input.hazards[0]?.category !== null)) rule('absence_must_stand_alone');
  const conclusion = input.socialSecurity;
  if (conclusion && (source.type !== 'social_security_exposure_report' || !pack.classifySocialSecurity || ![null, 15, 20, 25].includes(conclusion.years)
    || !conclusion.agentCodes.length || new Set(conclusion.agentCodes).size !== conclusion.agentCodes.length
    || conclusion.agentCodes.some(code => !input.hazards.some(hazard => hazard.code === code))
    || (conclusion.years !== null && conclusion.agentCodes.includes(pack.absenceCode)))) rule('invalid_social_security_conclusion', 'invalid_input');
  const old = input.groupId ? await groupOf(ctx, input.groupId, true) : null;
  ctx.expectVersion(old?.version ?? 0);
  if (old && (old.establishmentId !== establishment.id || old.code !== input.code)) rule('group_identity_fixed');
  const groupId = old?.id ?? newId();
  const version = (old?.version ?? 0) + 1;
  if (old) await ctx.tx.update(safetyGroup).set({ name: input.name, version }).where(and(tenant(ctx, safetyGroup), eq(safetyGroup.id, groupId)));
  else await ctx.tx.insert(safetyGroup).values({ id: groupId, organizationId: ctx.organization.id, establishmentId: establishment.id, code: input.code, name: input.name });
  const [row] = await ctx.tx.insert(safetyGroupVersion).values({ organizationId: ctx.organization.id, groupId, activities: input.activities, environmentIds: [...new Set(input.environmentIds)], hazards: input.hazards, socialSecurity: conclusion ?? null, technicalDocumentId: source.id }).returning();
  await audit(ctx, 'group_version.saved', row!.id);
  return { groupId, groupVersionId: row!.id, version };
});

export const saveMappingRule = defineCommand('safety.saveMappingRule', async (ctx, input: { ruleId?: Id; groupId: Id; criteria: Placement<Id>; priority?: number; enabled?: boolean }) => {
  permission(ctx, MANAGE);
  const group = await groupOf(ctx, input.groupId, true);
  const t = safetyMappingRule;
  const old = input.ruleId ? required((await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.ruleId, input.ruleId))).orderBy(desc(t.version)).limit(1))[0], 'mapping_rule') : null;
  if (old && old.groupId !== group.id) rule('mapping_group_fixed');
  ctx.expectVersion(old?.version ?? 0);
  if (input.criteria.establishmentId && input.criteria.establishmentId !== group.establishmentId) rule('mapping_establishment_scope');
  if (Object.keys(input.criteria).some(key => !dimensions.some(dimension => dimension === key))) rule('mapping_criterion', 'invalid_input');
  const ruleId = old?.ruleId ?? newId();
  const version = (old?.version ?? 0) + 1;
  const [saved] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, groupId: group.id, ruleId, criteria: { ...input.criteria, establishmentId: group.establishmentId }, priority: input.priority ?? 0, enabled: input.enabled ?? true, version }).returning({ id: t.id });
  await audit(ctx, 'mapping_rule.saved', ruleId, undefined, [{ table: t, id: saved!.id, fields: [t.groupId, t.criteria, t.priority, t.enabled, t.version] }]);
  return { ruleId, version };
});

export const saveSafetyProfile = defineCommand('safety.saveSafetyProfile', async (ctx, input: {
  establishmentId: Id; from: LocalDate; exemptionDocumentId?: Id | null; exemptionUntil?: LocalDate | null; representative?: string | null;
}) => {
  permission(ctx, MANAGE);
  const site = await getEstablishment(ctx, { id: input.establishmentId, on: input.from });
  if (!site.attributes) rule('establishment_not_open');
  if (input.exemptionUntil && (!input.exemptionDocumentId || input.exemptionUntil <= input.from)) rule('invalid_exemption', 'invalid_input');
  if (input.exemptionDocumentId) {
    const document = await getDocument(ctx, { id: input.exemptionDocumentId });
    if (document.legalEntityId !== site.legalEntityId || document.personId) rule('technical_document_scope');
  }
  const pack = exposureRules(await getLegalEntity(ctx, { id: site.legalEntityId }), input.from);
  const risk = pack.riskGrade(site.attributes.packData, input.from);
  return profileTimeline.change(ctx, { subjectId: site.id, from: input.from, value: { riskGrade: risk.grade, riskDatasetVersion: risk.version, exemptionDocumentId: input.exemptionDocumentId ?? null, exemptionUntil: input.exemptionUntil ?? null, representative: input.representative ?? null } });
});

export const safetyProfile = defineQuery('safety.safetyProfile', async (ctx, input: { establishmentId: Id; date: LocalDate }) => {
  permission(ctx, VIEW);
  const site = await getEstablishment(ctx, { id: input.establishmentId, on: input.date });
  const profile = await profileTimeline.at(ctx, { subjectId: site.id, date: input.date });
  const pack = exposureRules(await getLegalEntity(ctx, { id: site.legalEntityId }), input.date);
  const risk = pack.riskGrade(site.attributes?.packData ?? {}, input.date);
  if (profile.state === 'unknown') return { state: profile.state, riskGrade: risk.grade, riskDatasetVersion: risk.version, riskStatus: risk.state, exemption: null };
  const { riskGrade, riskDatasetVersion, exemptionDocumentId, exemptionUntil } = profile.value;
  return { state: profile.state, riskGrade, riskDatasetVersion, riskStatus: riskGrade === null ? risk.state : 'known', exemption: exemptionDocumentId && (!exemptionUntil || input.date < exemptionUntil) ? { documentId: exemptionDocumentId, until: exemptionUntil } : null };
});

export const exposureRegister = defineQuery('safety.exposureRegister', async (ctx, input: { groupId?: Id }) => {
  permission(ctx, VIEW);
  const groups = await ctx.tx.select().from(safetyGroup).where(and(tenant(ctx, safetyGroup), input.groupId ? eq(safetyGroup.id, input.groupId) : undefined)).orderBy(safetyGroup.name).limit(200);
  const environments = await ctx.tx.select().from(safetyEnvironment).where(tenant(ctx, safetyEnvironment)).orderBy(safetyEnvironment.name).limit(200);
  const versions = input.groupId ? await ctx.tx.select().from(safetyGroupVersion).where(and(tenant(ctx, safetyGroupVersion), eq(safetyGroupVersion.groupId, input.groupId))).orderBy(desc(safetyGroupVersion.id)).limit(200) : [];
  return { groups, environments, versions };
});
