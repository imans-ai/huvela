import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { scopesOf } from '../../../kernel/access';
import type { AgendaSourceDefinition } from '../../../kernel/agenda';
import { recordAuditEvent } from '../../../kernel/audit';
import { portFor } from '../../../kernel/country';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, type Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { checkEvidence } from '../actions/operations';
import { structuralSite } from '../committee/records';
import { safetyCommitteeMeeting, safetyCommitteeTerm } from '../committee/schema';
import { permission, required, rule, tenant } from '../exposure/store';
import { programmeEvidence, programmesPack } from './ports';
import type { safetyStatisticsPeriod as statisticsPeriods } from './schema';
import { safetyPeriodicDuty as duties, safetyProfessional as professionals, safetyServiceAssignment as service } from './schema';

export const programmeKind = defineSubjectKind('safety_programme');
export const PROGRAMME_MANAGE = 'huvela.safety.documents_manage';
export const PROGRAMME_VIEW = 'huvela.safety.view';
export async function programmeRules(ctx: OperationContext, legalEntityId: Id, on: LocalDate) {
  return portFor(await getLegalEntity(ctx, { id: legalEntityId }), programmesPack, on);
}
export async function programmeAudit(ctx: CommandContext, legalEntityId: Id, id: Id, action: string, table: typeof duties | typeof service | typeof statisticsPeriods) {
  await recordAuditEvent(ctx, { action: `safety.programme.${action}`, subject: { kind: programmeKind, id, legalEntityId }, changes: [{ table, id, fields: [table.id] }] });
}

export const assignSpecialisedService = defineCommand('safety.assignSpecialisedService', async (ctx, input: { professionalId: Id; establishmentId: Id; weeklyHours: number; from: LocalDate; until?: LocalDate; source: 'internal' | 'provider'; centralisation?: string }) => {
  const site = await structuralSite(ctx, input.establishmentId, PROGRAMME_MANAGE);
  if (!Number.isInteger(input.weeklyHours) || input.weeklyHours <= 0 || input.weeklyHours > 60 || !LocalDate.is(input.from) || (input.until && (!LocalDate.is(input.until) || input.until < input.from))) rule('safety_service_input', 'invalid_input');
  const professional = required((await ctx.tx.select().from(professionals).where(and(tenant(ctx, professionals), eq(professionals.id, input.professionalId))))[0], 'professional_registration');
  if (professional.from > input.from || (professional.to && professional.to < input.from) || (input.source === 'provider') !== (professional.externalPartyId !== null)) rule('safety_service_registration');
  const [row] = await ctx.tx.insert(service).values({ organizationId: ctx.organization.id, ...input }).returning();
  await programmeAudit(ctx, site.legalEntityId, row!.id, 'service_assigned', service);
  return row!;
});

export const specialisedService = defineQuery('safety.specialisedService', async (ctx, input: { establishmentId: Id; on: LocalDate; riskGrade: number; headcount: number }) => {
  const site = await structuralSite(ctx, input.establishmentId, PROGRAMME_VIEW);
  const rules = await programmeRules(ctx, site.legalEntityId, input.on);
  const requirements = rules.sizing?.(input.riskGrade, input.headcount) ?? null;
  if (!requirements) return { state: 'unknown' as const, version: rules.version, requirements: [] };
  const rows = await ctx.tx.select({ id: professionals.id, specialty: professionals.speciality, hours: service.weeklyHours }).from(service)
    .innerJoin(professionals, and(eq(professionals.id, service.professionalId), eq(professionals.organizationId, service.organizationId)))
    .where(and(tenant(ctx, service), eq(service.establishmentId, site.id), lte(service.from, input.on), or(isNull(service.until), gte(service.until, input.on)),
      eq(professionals.verified, true), lte(professionals.from, input.on), or(isNull(professionals.to), gte(professionals.to, input.on))));
  const used = new Set<Id>();
  const checked = [...requirements].sort((a, b) => b.weeklyHours - a.weeklyHours).map((requirement) => {
    const filled = [];
    for (const row of rows) {
      if (filled.length >= requirement.positions) break;
      if (used.has(row.id) || row.specialty !== requirement.specialty || row.hours < requirement.weeklyHours) continue;
      used.add(row.id);
      filled.push(row.id);
    }
    return { ...requirement, filled: filled.length };
  });
  return { state: checked.every(row => row.filled >= row.positions) ? 'met' as const : 'gap' as const, version: rules.version, requirements: checked };
});

const HARASSMENT = 'harassment_prevention';
export const saveDuty = defineCommand('safety.saveDuty', async (ctx, input: { id?: Id; establishmentId: Id; code: string; from: LocalDate; to: LocalDate; due: LocalDate; evidenceIds?: Id[]; eventId?: Id; policyId?: Id; certificationCode?: string; state?: 'open' | 'done' | 'not_applicable' }) => {
  const site = await structuralSite(ctx, input.establishmentId, PROGRAMME_MANAGE);
  const { code, from, to, due } = input;
  if (!/^[a-z][a-z0-9_]{0,79}$/.test(code) || !LocalDate.is(from) || !LocalDate.is(to) || !LocalDate.is(due) || from > to || due < from || due > to) rule('safety_duty_input', 'invalid_input');
  const evidenceIds = input.evidenceIds ?? [];
  const state = input.state ?? 'open';
  if (code === HARASSMENT && (!(await programmeRules(ctx, site.legalEntityId, from)).harassmentDuty || state !== 'open')) rule('safety_duty_computed');
  if (state === 'done' && !evidenceIds.length) rule('safety_duty_evidence');
  await checkEvidence(ctx, site.legalEntityId, evidenceIds);
  const values = { establishmentId: site.id, legalEntityId: site.legalEntityId, code, from, to, due, state, evidenceIds, eventId: input.eventId ?? null,
    policyId: input.policyId ?? null, certificationCode: input.certificationCode ?? null,
  };
  const previous = input.id ? required((await ctx.tx.select().from(duties).where(and(tenant(ctx, duties), eq(duties.id, input.id), eq(duties.establishmentId, site.id))).for('update'))[0], 'periodic_duty') : null;
  if (previous) ctx.expectVersion(previous.version);
  const [row] = previous
    ? await ctx.tx.update(duties).set({ ...values, version: previous.version + 1 }).where(and(tenant(ctx, duties), eq(duties.id, previous.id))).returning()
    : await ctx.tx.insert(duties).values({ organizationId: ctx.organization.id, ...values }).returning();
  await programmeAudit(ctx, site.legalEntityId, row!.id, 'duty_saved', duties);
  return row!;
});

async function slots(ctx: OperationContext, duty: typeof duties.$inferSelect) {
  const adapter = programmeEvidence();
  const meeting = safetyCommitteeMeeting;
  const term = safetyCommitteeTerm;
  const matches = await ctx.tx.select({ topics: meeting.topics, minutesId: meeting.minutesId }).from(meeting)
    .innerJoin(term, and(eq(meeting.termId, term.id), eq(meeting.organizationId, term.organizationId)))
    .where(and(tenant(ctx, term), eq(term.establishmentId, duty.establishmentId), gte(meeting.on, duty.from), lte(meeting.on, duty.to)));
  return {
    acceptance: duty.policyId ? await adapter.acceptance?.(ctx, { ...duty, policyId: duty.policyId }) ?? 'unknown' : 'unknown',
    channel: await adapter.channel?.(ctx, duty.legalEntityId) ?? 'unknown',
    meetings: matches.some(row => row.minutesId && row.topics.includes(HARASSMENT)) ? 'met' as const : 'gap' as const,
    training: duty.certificationCode ? await adapter.training?.(ctx, { ...duty, certificationCode: duty.certificationCode }) ?? 'unknown' : 'unknown',
  };
}

export const periodicDuties = defineQuery('safety.periodicDuties', async (ctx, input: { establishmentId: Id }) => {
  await structuralSite(ctx, input.establishmentId, PROGRAMME_VIEW);
  const rows = await ctx.tx.select().from(duties).where(and(tenant(ctx, duties), eq(duties.establishmentId, input.establishmentId))).orderBy(duties.due);
  return Promise.all(rows.map(async ({ organizationId: _org, ...row }) => {
    const evidence = row.code === HARASSMENT ? await slots(ctx, { ...row, organizationId: ctx.organization.id }) : null;
    return { ...row, state: evidence && Object.values(evidence).every(slot => slot === 'met') ? 'done' as const : row.state, slots: evidence };
  }));
});

export const coverageStatement = defineQuery('safety.coverageStatement', async (ctx, input: { legalEntityId: Id; on: LocalDate }) => {
  permission(ctx, PROGRAMME_VIEW);
  if (ctx.actor.kind !== 'machine') {
    const { scopes } = await scopesOf(ctx, { capability: PROGRAMME_VIEW });
    if (!scopes.some(scope => scope.unitIds === null && (scope.legalEntityIds === null || scope.legalEntityIds.includes(input.legalEntityId)))) rule('safety_coverage_scope', 'no_access');
  }
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const rules = await programmeRules(ctx, entity.id, input.on);
  const terms = await ctx.tx.select({ establishmentId: safetyCommitteeTerm.establishmentId }).from(safetyCommitteeTerm)
    .where(and(tenant(ctx, safetyCommitteeTerm), eq(safetyCommitteeTerm.legalEntityId, entity.id), lte(safetyCommitteeTerm.from, input.on), gte(safetyCommitteeTerm.until, input.on)));
  const covered = [];
  for (const { establishmentId } of terms) {
    await structuralSite(ctx, establishmentId, PROGRAMME_VIEW);
    covered.push(establishmentId);
  }
  return { legalEntityId: entity.id, status: rules.sizing ? 'statutory' as const : 'recorded_only' as const,
    committee: covered.length ? 'held_in_huvela' as const : 'unknown' as const, establishmentIds: covered,
    specialisedService: rules.sizing ? 'unknown' as const : 'recorded_only' as const,
  };
});

export const periodicDutyAgenda: AgendaSourceDefinition = {
  code: 'safety.periodic_duties', area: 'safety', families: ['safety'], authoritative: true,
  async items(ctx, { from, to, legalEntityIds }) {
    const rows = await ctx.tx.select().from(duties).where(and(tenant(ctx, duties), inArray(duties.legalEntityId, legalEntityIds), gte(duties.due, from), lte(duties.due, to)));
    return { status: 'answered', items: await Promise.all(rows.map(async (row) => {
      const complete = row.code === HARASSMENT ? Object.values(await slots(ctx, row)).every(slot => slot === 'met') : row.state === 'done';
      return { key: `safety.periodic_duty:${row.id}`, family: 'safety', kind: 'deadline' as const, titleKey: 'huvela.safetyProgrammes.duties',
        establishmentId: row.establishmentId, legalEntityId: row.legalEntityId, due: row.due, dataClass: null,
        completion: complete ? 'done' as const : row.state === 'not_applicable' ? 'not_applicable' as const : 'open' as const,
        explanation: { ruleKey: 'huvela.safetyProgrammes.duties' }, link: '/huvela/safety/inspections/duties',
      };
    })) };
  },
};
