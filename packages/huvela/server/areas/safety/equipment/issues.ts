import { and, eq, desc, getTableColumns, inArray, lte, or } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { type Identified, requireIdentifiedWorker } from '../../../kernel/devices';
import { acceptDocument, acceptanceStatus, recordOnBehalfFor, requestAcceptanceFor, storeDocumentFor, withdrawAcceptanceFor, type DocumentFile } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { getLegalEntity, listLegalEntities } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { today } from '../../../kernel/time';
import { actor, permission, required, rule, safetyRecordKind, tenant } from '../exposure/store';
import { equipmentIssue, safetyView } from '../requirements/access';
import { requirementsPack } from '../requirements/ports';
import { safetyRequirementRule } from '../requirements/schema';
import { safetyGroupVersion } from '../exposure/schema';
import { issueReasons, type IssueReason, type ItemDetails } from './model';
import { safetyPpeChargeReferral, safetyPpeDispute, safetyPpeIssue, safetyPpeItem, safetyPpeReturn, safetyPpeSizeProfile } from './schema';

type Issue = typeof safetyPpeIssue.$inferSelect;
const t = safetyPpeIssue;
const items = safetyPpeItem;
const conditionTable = safetyPpeReturn;

export const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export async function evidenceRequest(ctx: CommandContext, input: { id: Id; relationshipId: Id; legalEntityId: Id; personId: Id; title: string; lines: string[] }) {
  const file = { name: 'safety.html', generated: 'text/html' as const, bytes: new TextEncoder().encode(`<html><meta charset="utf-8"><h1>${escapeHtml(input.title)}</h1>${input.lines.map(line => `<p>${escapeHtml(line)}</p>`).join('')}</html>`) };
  const subject = { kind: safetyRecordKind, id: input.id };
  const document = await storeDocumentFor(ctx, { type: 'other', subject, title: input.title, legalEntityId: input.legalEntityId, relationshipId: input.relationshipId, dataClass: 'employment', retentionRule: 'occupational_health.exposure', file });
  return requestAcceptanceFor(ctx, { documentId: document.id, personId: input.personId, relationshipId: input.relationshipId, subject, level: 'acknowledgement' });
}

async function writeAudit(ctx: CommandContext, action: string, row: { id: Id; relationshipId: Id; personId: Id; legalEntityId: Id }, table: typeof t | typeof conditionTable | typeof safetyPpeChargeReferral | typeof safetyPpeDispute | typeof safetyPpeSizeProfile, id = row.id) {
  await recordAuditEvent(ctx, { action: `safety.${action}`, subject: { kind: safetyRecordKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId }, changes: [{ table, id, fields: [{ column: table.id, to: id }] }] });
}

async function authorizeIssue(ctx: OperationContext, { relationshipId, personId, legalEntityId, unitId }: { relationshipId: Id; personId: Id; legalEntityId: Id; unitId?: Id | 'unknown' }) {
  permission(ctx, equipmentIssue);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: equipmentIssue, subject: { relationshipId, personId, legalEntityId, unitId: unitId === 'unknown' ? undefined : unitId }, classes: ['employment'] });
}

/** Only the classification crosses into the Asset catalogue, never rules, groups or worker facts. */
export async function protectiveTypeNamed(ctx: OperationContext, input: { code: string; name: string }): Promise<boolean> {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[ -]+/g, '_');
  const names = new Set([normalize(input.code), normalize(input.name)]);
  const [entities, rules, groups] = await Promise.all([
    listLegalEntities(ctx, {}),
    ctx.tx.select({ target: safetyRequirementRule.target }).from(safetyRequirementRule).where(and(tenant(ctx, safetyRequirementRule), eq(safetyRequirementRule.kind, 'equipment'))),
    ctx.tx.select({ hazards: safetyGroupVersion.hazards }).from(safetyGroupVersion).where(tenant(ctx, safetyGroupVersion)),
  ]);
  if (rules.some(rule => names.has(normalize(rule.target))) || groups.some(group => group.hazards.some(hazard => hazard.equipmentTypes?.some(type => names.has(normalize(type)))))) return true;
  // The pack catalogue is authoritative for its named types (Brazil: NR-6); do not guess from
  // substrings.
  return entities.some((entity) => {
    const date = today(ctx.clock, entity.timeZone);
    return capability(entity, requirementsPack, date).level !== 'unsupported'
      && portFor(entity, requirementsPack, date).equipmentTypes.some(type => names.has(normalize(type)));
  });
}

export const saveItem = defineCommand('safety.saveItem', async (ctx, input: { id?: Id; legalEntityId: Id; type: string; details: ItemDetails }) => {
  permission(ctx, equipmentIssue);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const date = today(ctx.clock, entity.timeZone);
  const pack = portFor(entity, requirementsPack, date);
  const { type, details } = input;
  if (!type.trim() || !details.manufacturer.trim() || !details.model.trim() || (details.usefulLifeDays !== undefined && (!Number.isSafeInteger(details.usefulLifeDays) || details.usefulLifeDays <= 0))) rule('ppe_item_details', 'invalid_input');
  if (!pack.equipmentTypes.includes(type)) {
    const [rules, groups] = await Promise.all([
      ctx.tx.select({ id: safetyRequirementRule.id }).from(safetyRequirementRule).where(and(tenant(ctx, safetyRequirementRule), eq(safetyRequirementRule.kind, 'equipment'), eq(safetyRequirementRule.target, type))).limit(1),
      ctx.tx.select({ hazards: safetyGroupVersion.hazards }).from(safetyGroupVersion).where(tenant(ctx, safetyGroupVersion)),
    ]);
    if (!rules.length && !groups.some(g => g.hazards.some(h => h.equipmentTypes?.includes(type)))) rule('not_protective_equipment');
  }
  const prior = input.id ? required((await ctx.tx.select().from(items).where(and(tenant(ctx, items), eq(items.id, input.id), eq(items.legalEntityId, input.legalEntityId))).for('update'))[0], 'ppe_item') : null;
  if (prior) ctx.expectVersion(prior.version);
  const values = { type, details, legalEntityId: entity.id, version: (prior?.version ?? 0) + 1 };
  const id = prior?.id ?? newId();
  if (prior) await ctx.tx.update(items).set(values).where(and(tenant(ctx, items), eq(items.id, id)));
  else await ctx.tx.insert(items).values({ ...values, id, organizationId: ctx.organization.id });
  await recordAuditEvent(ctx, { action: 'safety.ppe_item.saved', subject: { kind: safetyRecordKind, id, legalEntityId: entity.id }, changes: [{ table: items, id, fields: [{ column: items.version, to: values.version }] }] });
  return { ...values, id };
});

interface IssueInput { relationshipId: Id; itemId: Id; quantity: number; size?: string; issuedOn: LocalDate; reason: IssueReason; guidance: string; exceptionReason?: string }

async function issue(ctx: CommandContext, input: IssueInput, prior?: Issue) {
  permission(ctx, equipmentIssue);
  const [subject] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.issuedOn });
  if (!subject) return rule('employment_relationship', 'not_found');
  await authorizeIssue(ctx, subject);
  const item = required((await ctx.tx.select().from(items).where(and(tenant(ctx, items), eq(items.id, input.itemId), eq(items.legalEntityId, subject.legalEntityId))).for('update'))[0], 'ppe_item');
  const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  if (input.issuedOn > today(ctx.clock, entity.timeZone)) rule('future_ppe_issue', 'invalid_input');
  const snapshot = prior?.itemId === item.id ? prior.snapshot : item.details;
  const type = prior?.itemId === item.id ? prior.type : item.type;
  const size = input.size?.trim() || null;
  if (!Number.isSafeInteger(input.quantity) || input.quantity <= 0 || (snapshot.serial && input.quantity !== 1) || !input.guidance.trim() || !issueReasons.includes(input.reason) || (snapshot.sizes.length > 0 && (!size || !snapshot.sizes.includes(size)))) rule('ppe_issue_details', 'invalid_input');
  if (snapshot.serial) {
    const other = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.itemId, item.id)));
    const returned = await ctx.tx.select({ issueId: conditionTable.issueId }).from(conditionTable).where(tenant(ctx, conditionTable));
    if (other.some(r => r.id !== prior?.id && !other.some(next => next.supersedes === r.id) && !returned.some(ret => ret.issueId === r.id))) rule('ppe_serial_already_held');
  }
  const certificateCheck = portFor(entity, requirementsPack, input.issuedOn).checkIssue(snapshot, input.issuedOn);
  const exceptionReason = input.exceptionReason?.trim() || null;
  if (certificateCheck !== 'valid' && !exceptionReason) rule('ppe_certificate_exception_reason_required');
  const id = newId();
  const guidance = input.guidance.trim();
  const request = await evidenceRequest(ctx, { ...subject, id, title: `${snapshot.manufacturer} ${snapshot.model}`, lines: [String(input.issuedOn), `${input.quantity} × ${snapshot.model}${size ? ` (${size})` : ''}`, ...(snapshot.serial ? [snapshot.serial] : []), ...(snapshot.certificate ? [snapshot.certificate.number] : []), guidance] });
  const row = { id, organizationId: ctx.organization.id, relationshipId: subject.relationshipId, personId: subject.personId, legalEntityId: subject.legalEntityId, itemId: item.id, type, snapshot, size, quantity: input.quantity, issuedOn: input.issuedOn, reason: input.reason, guidance, issuedBy: actor(ctx), certificateCheck, exceptionReason, requestId: request.id, supersedes: prior?.id ?? null };
  await ctx.tx.insert(t).values(row);
  await writeAudit(ctx, prior ? 'ppe_issue.corrected' : 'ppe_issue.recorded', row, t);
  return { id, requestId: request.id, certificateCheck };
}

export const recordIssue = defineCommand('safety.recordIssue', (ctx, input: IssueInput) => issue(ctx, input));

async function currentIssue(ctx: OperationContext, id: Id) {
  const row = required((await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id))).for('update'))[0], 'ppe_issue');
  await authorizeIssue(ctx, row);
  if ((await ctx.tx.select({ id: t.id }).from(t).where(and(tenant(ctx, t), eq(t.supersedes, id)))).length) rule('ppe_issue_superseded', 'version_conflict');
  return row;
}

export const correctIssue = defineCommand('safety.correctIssue', async (ctx, input: { issueId: Id; correction: string; quantity?: number; size?: string; guidance?: string; exceptionReason?: string }) => {
  const prior = await currentIssue(ctx, input.issueId);
  if (!input.correction.trim()) rule('ppe_correction_reason_required', 'invalid_input');
  if ((await ctx.tx.select({ id: conditionTable.id }).from(conditionTable).where(and(tenant(ctx, conditionTable), eq(conditionTable.issueId, prior.id)))).length) rule('ppe_already_returned');
  const status = await acceptanceStatus(ctx, { requestId: prior.requestId });
  if (status.state === 'pending') await withdrawAcceptanceFor(ctx, { requestId: prior.requestId, reason: input.correction.trim() });
  const result = await issue(ctx, { ...prior, size: input.size ?? prior.size ?? undefined, quantity: input.quantity ?? prior.quantity, guidance: input.guidance ?? prior.guidance, exceptionReason: input.exceptionReason ?? prior.exceptionReason ?? undefined }, prior);
  return result;
});

type Acknowledgement = { means: 'in_app'; contentHash: string; confirmed: boolean; locale?: string } | { means: 'on_behalf'; file: DocumentFile; signedOn?: LocalDate };
export const acknowledgeIssue = defineCommand('safety.acknowledgeIssue', async (ctx, input: { issueId: Id; ceremony: Acknowledgement }) => {
  const ceremony = input.ceremony;
  if (ceremony.means === 'in_app') {
    const row = required((await ctx.tx.select({ requestId: t.requestId }).from(t).where(and(tenant(ctx, t), eq(t.id, input.issueId))))[0], 'ppe_issue');
    return acceptDocument(ctx, { requestId: row.requestId, ...ceremony });
  }
  const row = await currentIssue(ctx, input.issueId);
  const [request] = await recordOnBehalfFor(ctx, { acceptanceIds: [row.requestId], outcome: 'signed', signedDocument: { file: ceremony.file, dataClass: 'employment' }, ...(ceremony.signedOn ? { signedOn: ceremony.signedOn } : {}) });
  return required(request, 'ppe_issue_acknowledgement');
});

export const recordReturn = defineCommand('safety.recordReturn', async (ctx, input: { issueId: Id; returnedOn: LocalDate; condition: string; reason?: 'returned' | 'recatalogued' }) => {
  const row = await currentIssue(ctx, input.issueId);
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  if ((!row.snapshot.durable && input.reason !== 'recatalogued') || input.returnedOn < row.issuedOn || input.returnedOn > today(ctx.clock, entity.timeZone) || !input.condition.trim()) rule('invalid_ppe_return');
  const [result] = await ctx.tx.insert(conditionTable).values({ id: newId(), organizationId: ctx.organization.id, issueId: row.id, returnedOn: input.returnedOn, condition: input.reason === 'recatalogued' ? 'recatalogued' : input.condition.trim(), receivedBy: actor(ctx) }).onConflictDoNothing().returning();
  if (!result) return rule('ppe_already_returned');
  await writeAudit(ctx, 'ppe_issue.returned', row, conditionTable, result.id);
  return result;
});

export const referCharge = defineCommand('safety.referCharge', async (ctx, input: { issueId: Id; reason: 'loss' | 'damage'; account: string; evidenceId?: Id }) => {
  const row = await currentIssue(ctx, input.issueId);
  if (!['loss', 'damage'].includes(input.reason) || !input.account.trim()) rule('ppe_charge_requires_loss_or_damage_and_account', 'invalid_input');
  const table = safetyPpeChargeReferral;
  const [referral] = await ctx.tx.insert(table).values({ id: newId(), organizationId: ctx.organization.id, issueId: row.id, reason: input.reason, account: input.account.trim(), evidenceId: input.evidenceId, referredBy: actor(ctx) }).onConflictDoNothing().returning();
  if (!referral) return rule('ppe_charge_already_referred');
  await writeAudit(ctx, 'ppe_charge.referred', row, table, referral.id);
  return referral;
});

export const disputeIssue = defineCommand('safety.disputeIssue', async (ctx, input: { issueId: Id; account: string; worker?: Identified }) => {
  const row = required((await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, input.issueId))).for('update'))[0], 'ppe_issue');
  if (!input.account.trim()) rule('ppe_dispute_account_required', 'invalid_input');
  if (input.worker) {
    requireIdentifiedWorker(ctx, input.worker);
    if (row.personId !== input.worker.personId || row.relationshipId !== input.worker.relationshipId) return rule('ppe_issue', 'not_found');
  }
  else {
    await authorize(ctx, { capability: 'huvela.self.use', selfOnly: true, subject: row, classes: ['employment'] });
  }
  const table = safetyPpeDispute;
  const [dispute] = await ctx.tx.insert(table).values({ id: newId(), organizationId: ctx.organization.id, issueId: row.id, account: input.account.trim(), open: true }).onConflictDoNothing().returning();
  if (!dispute) return rule('ppe_already_disputed');
  await writeAudit(ctx, 'ppe_issue.disputed', row, table, dispute.id);
  return { id: dispute.id };
});

export const saveSizeProfile = defineCommand('safety.saveSizeProfile', async (ctx, input: { relationshipId: Id; date: LocalDate; sizes: Record<string, string> }) => {
  const [subject] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.date });
  if (!subject) return rule('employment_relationship', 'not_found');
  await authorizeIssue(ctx, subject);
  const table = safetyPpeSizeProfile;
  const [row] = await ctx.tx.insert(table).values({ ...subject, id: newId(), organizationId: ctx.organization.id, sizes: input.sizes }).onConflictDoUpdate({ target: [table.organizationId, table.relationshipId], set: { sizes: input.sizes } }).returning();
  const saved = required(row, 'ppe_size_profile');
  await writeAudit(ctx, 'ppe_size_profile.saved', saved, table);
  return { id: saved.id };
});

export async function issueFacts(ctx: OperationContext, relationshipId: Id, date: LocalDate) {
  const rows = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.relationshipId, relationshipId), lte(t.issuedOn, date))).orderBy(desc(t.issuedOn), desc(t.id));
  return Promise.all(rows.filter(r => !rows.some(next => next.supersedes === r.id)).map(async (row) => {
    const [returned] = await ctx.tx.select().from(conditionTable).where(and(tenant(ctx, conditionTable), eq(conditionTable.issueId, row.id), lte(conditionTable.returnedOn, date)));
    const [disputed] = await ctx.tx.select({ id: safetyPpeDispute.id }).from(safetyPpeDispute).where(and(tenant(ctx, safetyPpeDispute), eq(safetyPpeDispute.issueId, row.id), eq(safetyPpeDispute.open, true)));
    return { row, returned: returned ?? null, disputed: Boolean(disputed) };
  }));
}

export const ppeCard = defineQuery('safety.ppeCard', async (ctx, input: { relationshipId: Id; forSelf?: boolean }) => {
  const capability = input.forSelf ? 'huvela.self.use' : ctx.can(equipmentIssue) ? equipmentIssue : safetyView;
  const rows = await readWithAccess(ctx, {
    capability, selfOnly: input.forSelf ?? false, subjectKind: safetyRecordKind, tables: t, subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), ...select }).from(t).where(and(tenant(ctx, t), where, eq(t.relationshipId, input.relationshipId))).orderBy(desc(t.issuedOn), desc(t.id)),
  });
  return Promise.all(rows.filter(row => row.requestId).map(async (row) => {
    const [returned] = await ctx.tx.select().from(conditionTable).where(and(tenant(ctx, conditionTable), eq(conditionTable.issueId, row.id)));
    return { ...row, returned: returned ?? null, acknowledgement: await acceptanceStatus(ctx, { requestId: row.requestId! }) };
  }));
});

export const ppeItems = defineQuery('safety.ppeItems', async (ctx, input: { legalEntityId: Id }) => {
  permission(ctx, equipmentIssue);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  return { types: portFor(entity, requirementsPack, today(ctx.clock, entity.timeZone)).equipmentTypes, items: await ctx.tx.select().from(items).where(and(tenant(ctx, items), eq(items.legalEntityId, input.legalEntityId))).orderBy(items.type, items.id).limit(200) };
});

/** State only, for references of an already authorized Issuance. No PPE facts or accounts cross this seam. */
export async function ppeIssuanceStatuses(ctx: OperationContext, input: { relationshipId: Id; ownerRefs: readonly Id[]; asOf: LocalDate }) {
  if (!input.ownerRefs.length) return [];
  const rows = await ctx.tx.select({ id: t.id, supersedes: t.supersedes }).from(t).where(and(tenant(ctx, t), eq(t.relationshipId, input.relationshipId), lte(t.issuedOn, input.asOf), or(inArray(t.id, [...input.ownerRefs]), inArray(t.supersedes, [...input.ownerRefs]))));
  const refs = rows.filter(r => input.ownerRefs.includes(r.id)).map(r => r.id);
  if (!refs.length) return [];
  const returns = await ctx.tx.select({ id: conditionTable.issueId, condition: conditionTable.condition }).from(conditionTable).where(and(tenant(ctx, conditionTable), inArray(conditionTable.issueId, refs), lte(conditionTable.returnedOn, input.asOf)));
  const disputes = await ctx.tx.select({ id: safetyPpeDispute.issueId }).from(safetyPpeDispute).where(and(tenant(ctx, safetyPpeDispute), inArray(safetyPpeDispute.issueId, refs), eq(safetyPpeDispute.open, true)));
  return refs.map(ownerRef => ({ ownerRef, withdrawn: rows.some(r => r.supersedes === ownerRef) || returns.some(r => r.id === ownerRef && r.condition === 'recatalogued'), disputed: disputes.some(r => r.id === ownerRef) }));
}
