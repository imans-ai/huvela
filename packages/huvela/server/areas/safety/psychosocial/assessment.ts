import type { PermissionCode } from '@imans/app-kit';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { accessContext, scopesOf, linkedUsersOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCatalogKind } from '../../../kernel/catalog';
import { getDocument } from '../../../kernel/documents';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { newId, type Id } from '../../../kernel/ids';
import { relationshipFacts, type RelationshipPredicate } from '../../../kernel/people-port';
import { admitRespondent, closeCollection as closeSurvey, openCollection as openSurvey, organizationMinimum, publishQuestionnaire, readRelease, type PublishedCount } from '../../../kernel/questionnaire';
import { getEstablishment } from '../../../kernel/structure';
import { Instant, TimeZone } from '../../../kernel/time';
import { getUnit, unitTree } from '../../org';
import { safetyAction } from '../actions/schema';
import { mayRead as mayReadCommittee } from '../committee/records';
import { activeAssignments, audit, groupOf, permission, required, rule, safetyRecordKind, tenant } from '../exposure/store';
import { safetyProfessional } from '../programmes/schema';
import { frozenGroup, reportingGroups, type Reach } from './groups';
import { assessmentInput, check, conclusionsInput, evidenceInput, loadTemplate, minimumInput, planInput, summaryInput, type Scope } from './inputs';
import { evidenceCheck } from './ports';
import { assessmentTable as assessments, conclusionTable as conclusions, evidenceTable as evidence, settingsTable as settings, summaryTable as summaries } from './schema';

export { loadTemplate } from './inputs';
export { registerEvidenceCheck } from './ports';

const MANAGE = 'huvela.safety.psychosocial_manage';
const SUMMARY = 'huvela.safety.psychosocial_summary';
const DEFAULT_MINIMUM = 10;
const GROUP = 'reporting_group';
const RELEASE = 'by_group';
export const FACTORS = ['workload', 'autonomy', 'support', 'role_clarity', 'relationships', 'harassment_and_violence', 'recognition', 'change'] as const;
export const factorCatalog = defineCatalogKind({ key: 'safety.psychosocial_factor', labelKey: 'huvela.safety.psychosocial.factors.label' });
type Row = typeof assessments.$inferSelect;
type Anchor = Pick<Row, 'legalEntityId' | 'unitId'>;
const today = (ctx: OperationContext) => Instant.inZone(ctx.clock.now(), TimeZone.utc).date;

async function standingScopes(ctx: OperationContext, capability: PermissionCode) {
  const { scopes } = await scopesOf(ctx, { capability });
  const { grants } = await accessContext(ctx);
  return scopes.filter(scope => grants.some(grant => grant.id === scope.grantId && grant.kind !== 'break_glass' && !grant.resource && !grant.constraints?.excludeOwnLine
    && (capability !== MANAGE || (grant.dataClasses.includes('directory') && grant.dataClasses.includes('employment')))));
}

async function canReach(ctx: OperationContext, capability: PermissionCode, anchor: Anchor) {
  if (ctx.actor.kind === 'machine') return true;
  if (!ctx.can(capability)) return false;
  return covers(await standingScopes(ctx, capability), anchor);
}

function covers(scopes: Awaited<ReturnType<typeof standingScopes>>, anchor: Anchor) {
  return scopes.some(scope => (scope.legalEntityIds === null || (anchor.legalEntityId !== null && scope.legalEntityIds.includes(anchor.legalEntityId)))
    && (scope.unitIds === null || (anchor.unitId !== null && scope.unitIds.includes(anchor.unitId))));
}

async function committeeCanRead(ctx: OperationContext, row: Row) {
  if (!row.legalEntityId || row.scope.kind === 'unit' || !ctx.can('huvela.safety.committee_view')) return false;
  const establishmentId = row.scope.kind === 'establishment' ? row.scope.id : (await groupOf(ctx, row.scope.id)).establishmentId;
  return mayReadCommittee(ctx, { establishmentId, legalEntityId: row.legalEntityId });
}

async function anchorFor(ctx: OperationContext, scope: Scope): Promise<Anchor> {
  if (scope.kind === 'unit') {
    const unit = await getUnit(ctx, { id: scope.id, on: today(ctx) });
    if (!unit.node) rule('psychosocial_unit_not_open');
    return { unitId: scope.id, legalEntityId: unit.node.legalEntityId };
  }
  const establishmentId = scope.kind === 'establishment' ? scope.id : (await groupOf(ctx, scope.id)).establishmentId;
  const establishment = await getEstablishment(ctx, { id: establishmentId, on: today(ctx) });
  return { unitId: null, legalEntityId: establishment.legalEntityId };
}

async function signerOf(ctx: OperationContext, id: Id) {
  const t = safetyProfessional;
  const [row] = await ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id)));
  const { name, council, number, jurisdiction, from, to } = required(row, 'professional');
  const on = today(ctx);
  if (from > on || (to && to <= on)) rule('professional_not_in_force');
  return { id, name, council, number, jurisdiction };
}

async function rowOf(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(assessments).where(and(tenant(ctx, assessments), eq(assessments.id, id)));
  return required((await (lock ? query.for('update') : query))[0], 'psychosocial_assessment');
}

async function editable(ctx: CommandContext, id: Id, states: readonly Row['state'][]) {
  permission(ctx, MANAGE);
  const row = await rowOf(ctx, id, true);
  if (!await canReach(ctx, MANAGE, row)) rule('psychosocial_scope', 'no_access');
  ctx.expectVersion(row.version);
  if (!states.includes(row.state)) rule('psychosocial_state');
  return row;
}

function header(row: Row) {
  const { id, title, method, scope, state, version, openedAt, closedAt, concludedAt } = row;
  return { id, title, method, scope, state, version, openedAt, closedAt, concludedAt };
}

async function change(ctx: CommandContext, row: Row, values: Partial<Row>, action: string) {
  const next = { ...values, version: row.version + 1 };
  await ctx.tx.update(assessments).set(next).where(and(tenant(ctx, assessments), eq(assessments.id, row.id)));
  await audit(ctx, `psychosocial.${action}`, row.id, undefined, [{ table: assessments, id: row.id, fields: [assessments.state, assessments.version] }]);
  return header({ ...row, ...next });
}

export const planAssessment = defineCommand('safety.planPsychosocialAssessment', async (ctx, raw: z.input<typeof planInput>) => {
  permission(ctx, MANAGE);
  const { title, scope, professionalId, method, template } = check(planInput, raw);
  const anchor = await anchorFor(ctx, scope);
  if (!await canReach(ctx, MANAGE, anchor)) rule('psychosocial_scope', 'no_access');
  await signerOf(ctx, professionalId);
  if (method === 'qualitative' && template !== undefined) rule('psychosocial_qualitative_template', 'invalid_input');
  const instrument = method === 'survey' ? loadTemplate(template) : null;
  ctx.expectVersion(0);
  const [row] = await ctx.tx.insert(assessments).values({ organizationId: ctx.organization.id, title, scope, professionalId, method, instrument, ...anchor, state: 'planned', groups: [] }).returning();
  const saved = row!;
  await audit(ctx, 'psychosocial.planned', saved.id, undefined, [{ table: assessments, id: saved.id, fields: [assessments.state, assessments.scope] }]);
  return header(saved);
});

export const setMinimum = defineCommand('safety.setPsychosocialMinimum', async (ctx, raw: z.input<typeof minimumInput>) => {
  permission(ctx, 'huvela.questionnaire.minimum_lower');
  if (!await canReach(ctx, MANAGE, { legalEntityId: null, unitId: null })) rule('psychosocial_scope', 'no_access');
  const { minimum, reason } = check(minimumInput, raw);
  const [row] = await ctx.tx.insert(settings).values({ organizationId: ctx.organization.id, minimum }).onConflictDoUpdate({ target: settings.organizationId, set: { minimum } }).returning();
  await recordAuditEvent(ctx, { action: 'safety.psychosocial.minimum_changed', subject: { kind: safetyRecordKind, id: row!.id }, reason, changes: [{ table: settings, id: row!.id, fields: [{ column: settings.minimum, to: minimum }] }] });
  return minimum;
});

async function minimums(ctx: OperationContext) {
  const [config] = await ctx.tx.select().from(settings).where(tenant(ctx, settings));
  const minimum = config?.minimum ?? DEFAULT_MINIMUM;
  return { minimum, effectiveMinimum: Math.max(minimum, (await organizationMinimum(ctx, { family: 'survey' })).minGroupSize) };
}

export const psychosocialSettings = defineQuery('safety.psychosocialSettings', async (ctx, _input: Record<string, never>) => {
  permission(ctx, 'huvela.safety.configure');
  if (!await canReach(ctx, 'huvela.safety.configure', { legalEntityId: null, unitId: null })) rule('psychosocial_scope', 'no_access');
  return { ...await minimums(ctx), canEdit: ctx.can('huvela.questionnaire.minimum_lower') && await canReach(ctx, MANAGE, { legalEntityId: null, unitId: null }) };
});

type ResolveUsers = typeof linkedUsersOf;

async function reachable(ctx: OperationContext, scope: Scope, resolveUsers: ResolveUsers): Promise<Reach[]> {
  const on = today(ctx);
  const assignment = scope.kind === 'exposure_group' ? await activeAssignments(ctx, on, { groupId: scope.id }) : null;
  const predicates: RelationshipPredicate[] = scope.kind === 'unit' ? [{ kind: 'unit', values: [scope.id], descendants: true }] : [{ kind: 'establishment', values: [scope.id] }];
  const facts = await relationshipFacts(ctx, assignment ? { on, relationshipIds: assignment.map(entry => entry.slot.relationshipId) } : { on, predicates });
  const users = await resolveUsers(ctx, facts.map(fact => fact.personId));
  const reach = new Map<string, Reach>();
  for (const fact of [...facts].sort((a, b) => a.start.localeCompare(b.start) || a.relationshipId.localeCompare(b.relationshipId))) {
    const userId = users.get(fact.personId);
    if (!userId || reach.has(userId)) continue;
    const line = fact.unitLine === 'unknown' ? [] : fact.unitLine;
    const scopeIndex = scope.kind === 'unit' ? line.indexOf(scope.id) : -1;
    reach.set(userId, { personId: fact.personId, userId, line: scopeIndex < 0 ? line : line.slice(0, scopeIndex + 1) });
  }
  return [...reach.values()];
}

/** Demo uses the same command with a fictional Host User for the rest of its cast. */
export function collectionOpening(resolveUsers: ResolveUsers) {
  return defineCommand('safety.openPsychosocialCollection', async (ctx, raw: z.input<typeof assessmentInput>) => {
    const { assessmentId } = check(assessmentInput, raw);
    const row = await editable(ctx, assessmentId, ['planned']);
    const anchor = await anchorFor(ctx, row.scope);
    if (row.legalEntityId !== anchor.legalEntityId || row.unitId !== anchor.unitId) rule('psychosocial_scope_changed');
    if (row.method === 'qualitative') return change(ctx, row, { state: 'collecting', openedAt: ctx.clock.now() }, 'opened');
    const { effectiveMinimum: minimum } = await minimums(ctx);
    const groups = reportingGroups(await reachable(ctx, row.scope, resolveUsers), minimum);
    if (groups.length === 0) return change(ctx, row, { state: 'collecting', method: 'qualitative', instrument: null, minimum, openedAt: ctx.clock.now() }, 'opened');
    const instrument = row.instrument!;
    const q = await publishQuestionnaire(ctx, { definition: {
      key: `safety.psychosocial_${newId().replaceAll('-', '')}`,
      title: { 'en': instrument.title, 'pt-br': instrument.title, 'es': instrument.title },
      items: instrument.items.map(item => ({ id: item.id, type: 'scale', text: { 'en': item.text, 'pt-br': item.text, 'es': item.text }, scale: { min: 1, max: item.bands.length } })),
    } });
    const collection = await openSurvey(ctx, { versionId: q.versionId, identityMode: 'anonymous', protocol: 'survey', dataClass: 'employment', minGroupSize: minimum, dimensions: [GROUP], release: {
      views: [{ key: RELEASE, groupBy: [GROUP] }],
      bands: Object.fromEntries(instrument.items.map(item => [item.id, Object.fromEntries((item.direction === 'ascending' ? item.bands : [...item.bands].reverse()).map((band, index) => [index + 1, band]))])),
      expectedGroups: groups.map(group => ({ group: { [GROUP]: group.id }, admitted: group.members.length })),
    } });
    const names = new Map((await unitTree(ctx, { on: today(ctx) })).units.map(unit => [unit.id, unit.name]));
    for (const group of groups) {
      for (const { personId, userId } of group.members) {
        await admitRespondent(ctx, { collectionId: collection.id, respondent: { personId, userId }, group: { [GROUP]: group.id } });
      }
    }
    return change(ctx, row, { state: 'collecting', openedAt: ctx.clock.now(), collectionId: collection.id, minimum: collection.minGroupSize, groups: groups.map(({ id, unitId }) => frozenGroup({ id, unitId }, names)) }, 'opened');
  });
}

export const openCollection = collectionOpening(linkedUsersOf);

export const attachEvidence = defineCommand('safety.attachPsychosocialEvidence', async (ctx, raw: z.input<typeof evidenceInput>) => {
  const { assessmentId, kind, referenceId, referenceKey = '' } = check(evidenceInput, raw);
  const row = await editable(ctx, assessmentId, ['planned', 'collecting', 'analysing']);
  if (kind === 'document') {
    const document = await getDocument(ctx, { id: referenceId });
    if (referenceKey || document.personId || document.relationshipId || document.dataClass.startsWith('health_') || (document.legalEntityId && row.legalEntityId !== document.legalEntityId)) rule('psychosocial_document_scope');
  }
  else {
    const verify = evidenceCheck(kind);
    if (!verify) rule('psychosocial_evidence_unavailable');
    if (!referenceKey || !await verify(ctx, { id: referenceId, key: referenceKey })) rule('psychosocial_evidence_unavailable');
  }
  const [saved] = await ctx.tx.insert(evidence).values({ organizationId: ctx.organization.id, assessmentId, kind, referenceId, referenceKey }).returning();
  await audit(ctx, 'psychosocial.evidence_attached', row.id, undefined, [{ table: evidence, id: saved!.id, fields: [evidence.kind] }]);
  const version = await change(ctx, row, {}, 'evidence_changed');
  return { id: saved!.id, version: version.version };
});

export const closeCollection = defineCommand('safety.closePsychosocialCollection', async (ctx, raw: z.input<typeof assessmentInput>) => {
  const row = await editable(ctx, check(assessmentInput, raw).assessmentId, ['collecting']);
  if (row.collectionId) await closeSurvey(ctx, { collectionId: row.collectionId });
  else {
    const [document] = await ctx.tx.select({ id: evidence.id }).from(evidence).where(and(tenant(ctx, evidence), eq(evidence.assessmentId, row.id), eq(evidence.kind, 'document'))).limit(1);
    if (!document) rule('psychosocial_document_required');
  }
  return change(ctx, row, { state: 'analysing', closedAt: ctx.clock.now() }, 'closed');
});

export const recordConclusion = defineCommand('safety.recordPsychosocialConclusion', async (ctx, raw: z.input<typeof conclusionsInput>) => {
  const input = check(conclusionsInput, raw);
  const row = await editable(ctx, input.assessmentId, ['analysing']);
  const signer = await signerOf(ctx, row.professionalId);
  const refs = await ctx.tx.select({ id: evidence.id }).from(evidence).where(and(tenant(ctx, evidence), eq(evidence.assessmentId, row.id)));
  const allowed = new Set(refs.map(ref => ref.id));
  if (new Set(input.conclusions.map(value => value.factor)).size !== input.conclusions.length) rule('psychosocial_duplicate_factor', 'invalid_input');
  if (input.conclusions.some(value => value.evidenceIds.some(id => !allowed.has(id)))) rule('psychosocial_conclusion_evidence', 'invalid_input');
  const saved = await ctx.tx.insert(conclusions).values(input.conclusions.map(value => ({ ...value, signer, organizationId: ctx.organization.id, assessmentId: row.id }))).returning();
  for (const conclusion of saved) {
    await audit(ctx, 'psychosocial.conclusion_recorded', row.id, undefined, [{ table: conclusions, id: conclusion.id, fields: [conclusions.factor, conclusions.level] }]);
  }
  return change(ctx, row, { state: 'concluded', concludedAt: ctx.clock.now() }, 'concluded');
});

export const releaseSummary = defineCommand('safety.releasePsychosocialSummary', async (ctx, raw: z.input<typeof summaryInput>) => {
  const input = check(summaryInput, raw);
  const row = await editable(ctx, input.assessmentId, ['concluded']);
  const actionIds = [...new Set(input.actionIds ?? [])];
  const site = row.scope.kind === 'establishment' ? row.scope.id : row.scope.kind === 'exposure_group' ? (await groupOf(ctx, row.scope.id)).establishmentId : null;
  const actions = await ctx.tx.select({ id: safetyAction.id }).from(safetyAction).where(and(tenant(ctx, safetyAction), eq(safetyAction.originKind, 'psychosocial_assessment'), eq(safetyAction.originRef, row.id),
    site ? eq(safetyAction.establishmentId, site) : undefined, row.legalEntityId ? eq(safetyAction.legalEntityId, row.legalEntityId) : undefined));
  if (actionIds.some(id => !actions.some(action => action.id === id))) rule('psychosocial_summary_action', 'invalid_input');
  const [saved] = await ctx.tx.insert(summaries).values({ organizationId: ctx.organization.id, assessmentId: row.id, text: input.text, actionIds, releasedAt: ctx.clock.now() }).onConflictDoNothing().returning();
  if (!saved) rule('psychosocial_already_released');
  await audit(ctx, 'psychosocial.summary_released', row.id, undefined, [{ table: summaries, id: saved.id, fields: [summaries.releasedAt] }]);
  return change(ctx, row, {}, 'shared');
});

function participation(answered: PublishedCount | null, admitted: number | null) {
  if (!answered || !admitted) return null;
  const rate = (n: number) => Math.round(n * 100 / admitted);
  return 'exact' in answered ? { percent: rate(answered.exact) } : { from: rate(answered.from), to: rate(Math.min(admitted, (answered.below ?? admitted + 1) - 1)) };
}

async function resultsOf(ctx: OperationContext, row: Row) {
  if (!row.collectionId || !row.instrument || (row.state !== 'analysing' && row.state !== 'concluded')) return [];
  const release = await readRelease(ctx, { collectionId: row.collectionId, view: RELEASE });
  const byFactor = Map.groupBy(row.instrument.items, item => item.factor);
  return row.groups.map((group) => {
    const cell = release.cells.find(entry => entry.group[GROUP] === group.id);
    const factors: Record<string, { value: string; percent: number }[]> = {};
    if (cell?.decision === 'shown') {
      for (const [factor, items] of byFactor) {
        const shown = items.map(item => cell.items[item.id]);
        // Every item is required. Use only the band shares disclosure published, including its
        // coarser band-only view when this caller's minimum is below the detail floor.
        if (!shown.every(item => item !== undefined && item.decision !== 'hidden')) continue;
        factors[factor] = [...new Set(items.flatMap(item => item.bands))].map(value => ({ value, percent: Math.round(shown.reduce((sum, item) => sum + (item.bands.find(band => band.value === value)?.percent ?? 0), 0) / shown.length) }));
      }
    }
    return { groupId: group.id, participation: cell ? participation(cell.answered, cell.admitted) : null, factors };
  });
}

export const listAssessments = defineQuery('safety.listPsychosocialAssessments', async (ctx, input: { audience?: 'professional' | 'summary' }) => {
  const capability = input.audience === 'summary' ? SUMMARY : MANAGE;
  permission(ctx, capability);
  const scope = ctx.actor.kind === 'machine' ? null : await standingScopes(ctx, capability);
  const rows = ctx.tx.select({ row: assessments }).from(assessments);
  const found = await (input.audience === 'summary' ? rows.innerJoin(summaries, and(tenant(ctx, summaries), eq(summaries.assessmentId, assessments.id))) : rows)
    .where(tenant(ctx, assessments)).orderBy(assessments.title, assessments.id);
  const visible = [];
  for (const { row } of found) {
    if (scope === null || covers(scope, row) || (capability === SUMMARY && await committeeCanRead(ctx, row))) visible.push(header(row));
    if (visible.length === 200) break;
  }
  return visible;
});

export const assessment = defineQuery('safety.psychosocialAssessment', async (ctx, input: { assessmentId: Id }) => {
  permission(ctx, MANAGE);
  const row = await rowOf(ctx, input.assessmentId);
  if (!await canReach(ctx, MANAGE, row)) rule('psychosocial_scope', 'no_access');
  const [summary] = await ctx.tx.select().from(summaries).where(and(tenant(ctx, summaries), eq(summaries.assessmentId, row.id)));
  return {
    ...header(row), professionalId: row.professionalId, minimum: row.minimum, instrumentTitle: row.instrument?.title ?? null, groups: row.groups,
    evidence: await ctx.tx.select().from(evidence).where(and(tenant(ctx, evidence), eq(evidence.assessmentId, row.id))),
    conclusions: (await ctx.tx.select().from(conclusions).where(and(tenant(ctx, conclusions), eq(conclusions.assessmentId, row.id))))
      .map(({ id, factor, level, basis, evidenceIds, signer }) => ({ id, factor, level, basis, evidenceIds, professional: signer.name })),
    summary: summary ? { text: summary.text, releasedAt: summary.releasedAt, actionIds: summary.actionIds } : null,
    results: await resultsOf(ctx, row),
  };
});

export const releasedSummary = defineQuery('safety.releasedPsychosocialSummary', async (ctx, input: { assessmentId: Id }) => {
  permission(ctx, SUMMARY);
  const row = await rowOf(ctx, input.assessmentId);
  if (!await canReach(ctx, SUMMARY, row) && !await committeeCanRead(ctx, row)) rule('psychosocial_scope', 'no_access');
  const [saved] = await ctx.tx.select().from(summaries).where(and(tenant(ctx, summaries), eq(summaries.assessmentId, row.id)));
  const summary = required(saved, 'psychosocial_summary');
  const findings = await ctx.tx.select({ factor: conclusions.factor, level: conclusions.level }).from(conclusions).where(and(tenant(ctx, conclusions), eq(conclusions.assessmentId, row.id)));
  return { ...header(row), conclusions: findings, summary: { text: summary.text, releasedAt: summary.releasedAt, actionIds: summary.actionIds } };
});
