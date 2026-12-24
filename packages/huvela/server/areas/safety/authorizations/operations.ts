import { and, desc, eq, getTableColumns, gt, lte } from 'drizzle-orm';
import { z } from 'zod';
import { authorize, readWithAccess } from '../../../kernel/access';
import { addCatalogItem } from '../../../kernel/catalog';
import { acceptanceStatus, requestAcceptanceFor, storeDocumentFor } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { Instant, LocalDate, TimeZone, today } from '../../../kernel/time';
import { myTeam, personNames, relationshipKind } from '../../people';
import { issueFacts } from '../equipment/issues';
import { actor, anchorsOf, audit, permission, required, rule, tenant } from '../exposure/store';
import { type Clearance, evaluatePrerequisites, type PrerequisiteState } from './domain/evaluation';
import { criticalActivityKind, medicalClearance } from './ports';
import { type Scope, safetyAuthorityNotice, safetyAuthorization as t, safetyCriticalActivity as activities, scopeKinds } from './schema';

const manage = 'huvela.safety.authorizations_manage';
const view = 'huvela.safety.view';
export const authorizationKind = defineSubjectKind('safety_authorization');
const presentDay = (ctx: OperationContext) => today(ctx.clock, TimeZone.utc);
type Authorization = typeof t.$inferSelect;
type Activity = typeof activities.$inferSelect;
type ClearanceKey = { relationshipId: Id; activity: string; scope: Scope };

const changed = defineEventType('safety.authorization.changed.v1', z.object({ relationshipId: Id.schema, effectiveDate: LocalDate.schema }));

async function logChange(ctx: CommandContext, row: Authorization, action: string, date: LocalDate, fields: readonly import('../../../kernel/audit').AuditField[]) {
  await audit(ctx, `authorization.${action}`, row.id, row, [{ table: t, id: row.id, fields }]);
  await publish(ctx, changed, { subject: { kind: authorizationKind, id: row.id }, legalEntityId: row.legalEntityId, data: { relationshipId: row.relationshipId, effectiveDate: date } });
}

export const saveCriticalActivity = defineCommand('safety.saveCriticalActivity', async (ctx, input: { code: string; name: string; from: LocalDate; training: readonly string[]; equipment: readonly string[]; medical: boolean }) => {
  permission(ctx, manage);
  const { code, medical } = input;
  const name = input.name.trim();
  const from = LocalDate.parse(input.from);
  const training = [...new Set(input.training)];
  const equipment = [...new Set(input.equipment)];
  const validCode = (value: string) => /^[a-z][a-z0-9_.-]{0,79}$/.test(value);
  if (!name || name.length > 200 || ![code, ...training, ...equipment].every(validCode)) rule('invalid_critical_activity', 'invalid_input');
  const item = await addCatalogItem(ctx, { kind: criticalActivityKind.key, code, labels: { [ctx.organization.locales[0] ?? 'pt-br']: name }, activeFrom: from });
  const [row] = await ctx.tx.insert(activities).values({ organizationId: ctx.organization.id, catalogItemId: item.id!, code, name, from, training, equipment, medical }).returning();
  await audit(ctx, 'critical_activity.saved', row!.id);
  return { id: row!.id, code };
});

async function activityOf(ctx: OperationContext, code: string) {
  return (await ctx.tx.select().from(activities).where(and(tenant(ctx, activities), eq(activities.code, code))))[0];
}

async function allowWrite(ctx: OperationContext, row: Pick<Authorization, 'relationshipId' | 'personId' | 'legalEntityId'>) {
  permission(ctx, manage);
  if (ctx.actor.kind !== 'machine') await authorize(ctx, { capability: manage, subject: row, classes: ['employment'] });
}

export const draftAuthorization = defineCommand('safety.draftAuthorization', async (ctx, input: ClearanceKey & { from: LocalDate; until: LocalDate }) => {
  permission(ctx, manage);
  const from = LocalDate.parse(input.from);
  const until = LocalDate.parse(input.until);
  const scope = input.scope;
  if (until <= from || !scopeKinds.includes(scope.kind)) rule('invalid_authorization_scope_or_dates', 'invalid_input');
  const scopeRef = Id.parse(scope.ref);
  const anchors = await anchorsOf(ctx, input.relationshipId, from);
  await allowWrite(ctx, anchors);
  if (scope.kind === 'establishment') {
    const site = await getEstablishment(ctx, { id: scopeRef });
    if (site.legalEntityId !== anchors.legalEntityId) rule('authorization_scope_outside_entity', 'invalid_input');
  }
  const activity = required(await activityOf(ctx, input.activity), 'critical_activity');
  if (activity.from > from) rule('critical_activity_not_active');
  // Serialize competing drafts on the same activity, including the first draft for a scope.
  await ctx.tx.select({ id: activities.id }).from(activities).where(and(tenant(ctx, activities), eq(activities.id, activity.id))).for('update');
  const prior = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.relationshipId, input.relationshipId), eq(t.activityId, activity.id), eq(t.scopeKind, scope.kind), eq(t.scopeRef, scopeRef), lte(t.from, until), gt(t.until, from)));
  if (prior.some(row => (row.from < until && (!row.revokedOn || row.revokedOn > from)) || row.from === from)) rule('authorization_period_overlaps');
  const [created] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, relationshipId: anchors.relationshipId, personId: anchors.personId, legalEntityId: anchors.legalEntityId,
    activityId: activity.id, scopeKind: scope.kind, scopeRef, from, until, attestations: [], holds: [], version: 1,
  }).returning();
  await logChange(ctx, created!, 'drafted', from, [t.activityId, t.scopeKind, t.scopeRef, t.from, t.until]);
  return { id: created!.id, version: created!.version };
});

async function editing(ctx: CommandContext, id: Id) {
  permission(ctx, manage);
  const [row] = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id))).for('update');
  const record = required(row, 'safety_authorization');
  await allowWrite(ctx, record);
  ctx.expectVersion(record.version);
  return record;
}

async function update(ctx: CommandContext, row: Authorization, patch: Partial<typeof t.$inferInsert>, action: string, date: LocalDate) {
  await ctx.tx.update(t).set({ ...patch, version: row.version + 1 }).where(and(tenant(ctx, t), eq(t.id, row.id)));
  const columns = getTableColumns(t);
  await logChange(ctx, row, action, date, [t.version, ...Object.entries(columns).filter(([key]) => key !== 'version' && Object.hasOwn(patch, key)).map(([, column]) => column)]);
  return { id: row.id, version: row.version + 1 };
}

async function prerequisites(ctx: OperationContext, row: Pick<Authorization, 'relationshipId' | 'attestations'>, activity: Activity, date: LocalDate) {
  const { relationshipId } = row;
  const medical = await medicalClearance(ctx, { relationshipId, activity: activity.code, activityId: activity.id, date, fitnessRequired: activity.medical });
  const medicalState = { cleared: 'met', not_cleared: 'unmet', pending: 'pending', unknown: 'unknown' } as const;
  const states: PrerequisiteState[] = [medicalState[medical]];
  for (const code of activity.training) {
    states.push(row.attestations.some(attestation => attestation.certificationCode === code && attestation.from <= date && date < attestation.until) ? 'met' : 'unknown');
  }
  const equipment = activity.equipment.length ? await issueFacts(ctx, relationshipId, date) : [];
  for (const type of activity.equipment) {
    const matches = equipment.filter(({ row, returned }) => row.type === type && !returned
      && (!row.snapshot.productExpiry || row.snapshot.productExpiry >= date)
      && (!row.snapshot.nextInspectionOn || row.snapshot.nextInspectionOn >= date)
      && (!row.snapshot.usefulLifeDays || date < LocalDate.addDays(row.issuedOn, row.snapshot.usefulLifeDays)));
    states.push(matches.some(({ row, disputed }) => row.certificateCheck === 'valid' && !disputed) ? 'met' : matches.some(({ disputed }) => disputed) ? 'pending' : matches.length ? 'unknown' : 'unmet');
  }
  return { medical, value: evaluatePrerequisites(states) };
}

async function activityFor(ctx: OperationContext, row: Authorization) {
  return required((await ctx.tx.select().from(activities).where(and(tenant(ctx, activities), eq(activities.id, row.activityId))))[0], 'critical_activity');
}

export const attestTraining = defineCommand('safety.attestTraining', async (ctx, input: { id: Id; certificationCode: string; from: LocalDate; until: LocalDate; reference: string }) => {
  const row = await editing(ctx, input.id);
  const { certificationCode } = input;
  const from = LocalDate.parse(input.from);
  const until = LocalDate.parse(input.until);
  const reference = input.reference.trim();
  if (row.revokedOn) rule('authorization_revoked');
  if (!(await activityFor(ctx, row)).training.includes(certificationCode)) rule('training_not_required', 'invalid_input');
  if (!reference || reference.length > 300 || until <= from || from >= row.until || until <= row.from) rule('invalid_training_attestation', 'invalid_input');
  return update(ctx, row, { attestations: [...row.attestations, { certificationCode, from, until, reference, attestedBy: actor(ctx) }] }, 'training_attested', from);
});

export const issueAuthorization = defineCommand('safety.issueAuthorization', async (ctx, input: { id: Id }) => {
  const row = await editing(ctx, input.id);
  if (row.issuedOn || row.revokedOn) rule('authorization_not_draft');
  const issuedOn = presentDay(ctx);
  if (issuedOn >= row.until) rule('authorization_expired');
  const activity = await activityFor(ctx, row);
  const evaluated = await prerequisites(ctx, row, activity, issuedOn > row.from ? issuedOn : row.from);
  if (evaluated.value !== 'cleared') rule(`prerequisites_${evaluated.value}`);
  const subject = { kind: authorizationKind, id: row.id };
  const text = `<p>Autorização de segurança / Safety Authorization / Autorización de seguridad</p><p>${activity.code} · ${row.scopeKind}: ${row.scopeRef} · [${row.from}, ${row.until})</p>`;
  const letter = await storeDocumentFor(ctx, { type: 'other', subject, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, dataClass: 'employment',
    file: { name: 'safety-authorization.html', bytes: new TextEncoder().encode(text), generated: 'text/html' }, retentionRule: 'occupational_health.exposure',
  });
  const request = await requestAcceptanceFor(ctx, { documentId: letter.id, personId: row.personId, relationshipId: row.relationshipId, subject, level: 'simple_signature' });
  const updated = await update(ctx, row, { issuedOn, issuedBy: actor(ctx), letterId: letter.id, requestId: request.id }, 'issued', issuedOn);
  return { ...updated, requestId: request.id };
});

export const holdAuthorization = defineCommand('safety.holdAuthorization', async (ctx, input: { id: Id; from: LocalDate; until?: LocalDate; reason: string }) => {
  const row = await editing(ctx, input.id);
  const from = LocalDate.parse(input.from);
  const until = input.until ? LocalDate.parse(input.until) : null;
  const reason = input.reason.trim();
  if (!row.issuedOn || row.revokedOn) rule('authorization_not_issued');
  if (!reason || reason.length > 500 || from < row.from || from < row.issuedOn || from >= row.until || (until && (until <= from || until > row.until))) rule('invalid_authorization_hold', 'invalid_input');
  return update(ctx, row, { holds: [...row.holds, { from, until, reason }] }, 'held', from);
});

export const revokeAuthorization = defineCommand('safety.revokeAuthorization', async (ctx, input: { id: Id; on: LocalDate }) => {
  const row = await editing(ctx, input.id);
  const on = LocalDate.parse(input.on);
  if (row.revokedOn) rule('authorization_revoked');
  if (on < row.from || (row.issuedOn && on < row.issuedOn) || on >= row.until) rule('invalid_authorization_revocation', 'invalid_input');
  return update(ctx, row, { revokedOn: on }, 'revoked', on);
});

export const saveAuthorityNotice = defineCommand('safety.saveAuthorityNotice', async (ctx, input: { legalEntityId: Id; authority: string; reference: string; sentOn: LocalDate }) => {
  permission(ctx, manage);
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const reference = input.reference.trim();
  const authority = input.authority.trim();
  const sentOn = LocalDate.parse(input.sentOn);
  if (!reference || !authority || reference.length > 200 || authority.length > 200 || sentOn > presentDay(ctx)) rule('invalid_authority_notice', 'invalid_input');
  const [saved] = await ctx.tx.insert(safetyAuthorityNotice).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, authority, reference, sentOn }).onConflictDoNothing().returning();
  if (!saved) rule('authority_notice_already_recorded');
  await audit(ctx, 'authority_notice.saved', saved.id);
  return { id: saved.id };
});

type ReadCapability = typeof manage | typeof view | 'huvela.self.use' | 'huvela.team.use';
async function visibleRows(ctx: OperationContext, capability: ReadCapability, filter: { relationshipId?: Id; activityId?: Id; scope?: Scope; date?: LocalDate }) {
  return readWithAccess(ctx, {
    capability, selfOnly: capability === 'huvela.self.use', tables: t, subjectKind: relationshipKind, logAllClasses: true,
    subject: { person: t.personId, relationship: t.relationshipId, legalEntity: t.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(t), ...select }).from(t).where(and(tenant(ctx, t), where,
      filter.relationshipId ? eq(t.relationshipId, filter.relationshipId) : undefined,
      filter.activityId ? eq(t.activityId, filter.activityId) : undefined,
      filter.scope ? and(eq(t.scopeKind, filter.scope.kind), eq(t.scopeRef, filter.scope.ref)) : undefined,
      filter.date ? lte(t.from, filter.date) : undefined,
    )).orderBy(desc(t.from), t.id),
  });
}

type State = 'draft' | 'awaiting_acceptance' | 'effective' | 'suspended' | 'expired' | 'revoked';
async function assessment(ctx: OperationContext, row: Awaited<ReturnType<typeof visibleRows>>[number], activity: Activity, date: LocalDate): Promise<{ value: Clearance; state: State; medical?: Clearance }> {
  if (!row.from || !row.until || !row.relationshipId || !row.attestations || !row.holds || date < row.from) return { value: 'unknown', state: 'draft' };
  if (row.revokedOn && row.revokedOn <= date) return { value: 'not_cleared', state: 'revoked' };
  if (date >= row.until) return { value: 'not_cleared', state: 'expired' };
  if (row.holds.some(hold => hold.from <= date && (!hold.until || date < hold.until))) return { value: 'not_cleared', state: 'suspended' };
  const result = await prerequisites(ctx, { relationshipId: row.relationshipId, attestations: row.attestations }, activity, date);
  if (!row.issuedOn || row.issuedOn > date || !row.requestId) return { ...result, value: result.value === 'cleared' ? 'pending' : result.value, state: 'draft' };
  const response = await acceptanceStatus(ctx, { requestId: row.requestId });
  const accepted = response.acceptedAt && Instant.inZone(Instant.parse(response.acceptedAt), TimeZone.utc).date <= date;
  if (!accepted) return { ...result, value: result.value === 'not_cleared' ? 'not_cleared' : 'pending', state: 'awaiting_acceptance' };
  return { ...result, state: result.value === 'cleared' ? 'effective' : 'suspended' };
}

export const clearance = defineQuery('safety.clearance', async (ctx, input: ClearanceKey & { date: LocalDate }): Promise<Clearance> => {
  const date = LocalDate.parse(input.date);
  const activity = await activityOf(ctx, input.activity);
  if (!activity) return 'unknown';
  for (const capability of [manage, view, 'huvela.self.use', 'huvela.team.use'] as const) {
    if (!ctx.can(capability)) continue;
    const rows = await visibleRows(ctx, capability, { relationshipId: input.relationshipId, scope: input.scope, activityId: activity.id, date });
    const row = rows.find(record => record.relationshipId && record.from && record.attestations);
    if (row) return (await assessment(ctx, row, activity, date)).value;
  }
  return 'unknown';
});

export const authorizations = defineQuery('safety.authorizations', async (ctx, _input: Record<string, never>) => {
  const date = presentDay(ctx);
  const rows = await visibleRows(ctx, manage, {});
  const { names } = await personNames(ctx, { ids: rows.flatMap(row => row.personId ? [row.personId] : []), purpose: 'everyday' });
  const definitions = await ctx.tx.select().from(activities).where(tenant(ctx, activities)).orderBy(activities.name);
  return { date, activities: definitions.map(({ medical, ...definition }) => ({ ...definition, medicalRequired: medical })), records: await Promise.all(rows.flatMap((row) => {
    const activity = definitions.find(definition => definition.id === row.activityId);
    if (!activity || !row.scopeKind || !row.scopeRef || !row.relationshipId || !row.from || !row.until || !row.attestations) return [];
    return [assessment(ctx, row, activity, date).then(status => ({ id: row.id, activity: activity.name, relationshipId: row.relationshipId!, personName: row.personId ? names[row.personId] ?? null : null, scope: { kind: row.scopeKind!, ref: row.scopeRef! }, from: row.from!, until: row.until!, version: row.version!, attestations: row.attestations!, ...status }))];
  })) };
});

export const teamAuthorizations = defineQuery('safety.teamAuthorizations', async (ctx, _input: Record<string, never>) => {
  const team = await myTeam(ctx, {});
  const definitions = await ctx.tx.select().from(activities).where(tenant(ctx, activities));
  return Promise.all(team.reports.map(async ({ relationshipId, name }) => {
    const rows = await visibleRows(ctx, 'huvela.team.use', { relationshipId, date: team.on });
    const seen = new Set<string>();
    const statuses = [];
    for (const row of rows) {
      const activity = definitions.find(definition => definition.id === row.activityId);
      if (!activity || !row.scopeKind || !row.scopeRef) continue;
      const key = `${activity.id}:${row.scopeKind}:${row.scopeRef}`;
      if (seen.has(key)) continue;
      seen.add(key);
      statuses.push({ id: row.id, activity: activity.name, scope: { kind: row.scopeKind, ref: row.scopeRef }, value: (await assessment(ctx, row, activity, team.on)).value });
    }
    return { relationshipId, name, statuses };
  }));
});
