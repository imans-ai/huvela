import { and, eq, getTableColumns } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { getDocument } from '../../../kernel/documents';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { relationshipFacts } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { Instant, LocalDate, today } from '../../../kernel/time';
import { z } from 'zod';
import { refuseChoice } from './domain/choice';
import { MANAGE_CHOICES, OWN_CHOICES, choiceRules, lifeEventKind, windowKind } from './programs';
import { benefitElection as e, lifeEvent as l, benefitProgram as p, benefitProgramVersion as v, choiceWindow as w, lifeKinds } from './schema';

export const CHOICE_ACTIVITY = 'compensation.benefit_choice';
export const LIFE_ACTIVITY = 'compensation.benefit_life_event';
export const windowDeadline = defineWorkKind('compensation.windowClosing', z.object({ windowId: Id.schema }));
export const windowOpened = defineEventType('compensation.choiceWindow.opened.v1', z.object({ windowId: Id.schema }));

export const organization = (ctx: OperationContext) => ctx.organization.id;
export const windowMatch = (ctx: OperationContext, id: Id) => and(eq(w.organizationId, organization(ctx)), eq(w.id, id));
const lifeMatch = (ctx: OperationContext, id: Id) => and(eq(l.organizationId, organization(ctx)), eq(l.id, id));
export const subjectOf = ({ personId, legalEntityId, relationshipId }: { personId: Id; legalEntityId: Id; relationshipId: Id }) => ({ personId, legalEntityId, relationshipId });

export async function windowOf(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select().from(w).where(windowMatch(ctx, id));
  if (!row) refuseChoice('window_not_found', 'not_found');
  return row;
}

export async function versionOf(ctx: OperationContext, id: Id) {
  const [row] = await ctx.tx.select({ version: getTableColumns(v), legalEntityId: p.legalEntityId, name: p.name }).from(v)
    .innerJoin(p, and(eq(v.organizationId, p.organizationId), eq(v.programId, p.id)))
    .where(and(eq(v.organizationId, organization(ctx)), eq(v.id, id)));
  if (!row) refuseChoice('program_version_not_found', 'not_found');
  return row;
}

export type WindowInput = Pick<typeof w.$inferInsert, 'programVersionId' | 'opensAt' | 'closesAt' | 'effectiveFrom'> & { categories?: string[] };

async function createWindow(ctx: CommandContext, input: WindowInput & { kind: typeof w.$inferSelect.kind; relationshipIds: Id[]; lifeEventId?: Id }) {
  const { programVersionId, kind, relationshipIds, lifeEventId, categories } = input;
  const opensAt = Instant.parse(input.opensAt);
  const closesAt = Instant.parse(input.closesAt);
  const effectiveFrom = LocalDate.parse(input.effectiveFrom);
  if (opensAt >= closesAt || closesAt <= ctx.clock.now() || !relationshipIds.length || relationshipIds.length > 1000 || new Set(relationshipIds).size !== relationshipIds.length) {
    refuseChoice('invalid_window', 'invalid_input');
  }
  const { legalEntityId, version } = await versionOf(ctx, programVersionId);
  await authorize(ctx, { capability: MANAGE_CHOICES, subject: { personId: null, legalEntityId }, classes: [] });
  const { entity, rules } = await choiceRules(ctx, legalEntityId, effectiveFrom);
  const closesOn = Instant.inZone(closesAt, entity.timeZone).date;
  if (effectiveFrom < closesOn) refuseChoice('effective_before_deadline', 'invalid_input');
  if (categories && (!categories.length || categories.some(category => !version.terms.menu.some(line => line.category === category)))) {
    refuseChoice('invalid_window_categories', 'invalid_input');
  }
  const roster = await relationshipFacts(ctx, { relationshipIds, on: effectiveFrom });
  if (roster.length !== relationshipIds.length || roster.some(fact => fact.legalEntityId !== legalEntityId || fact.start > effectiveFrom || (fact.end && fact.end < effectiveFrom))) {
    refuseChoice('invalid_window_population', 'invalid_input');
  }
  for (const fact of roster) {
    await authorize(ctx, { capability: MANAGE_CHOICES, subject: subjectOf(fact), classes: ['compensation'] });
  }
  const opensOn = Instant.inZone(opensAt, entity.timeZone).date;
  if (kind === 'new_hire' && (roster.length !== 1 || opensOn !== roster[0]?.start || closesOn > LocalDate.addDays(opensOn, rules.newHireDays))) {
    refuseChoice('invalid_new_hire_window', 'invalid_input');
  }
  if (kind === 'life_event' && closesOn > LocalDate.addDays(opensOn, rules.lifeEventDays)) refuseChoice('invalid_life_event_window', 'invalid_input');
  const [row] = await ctx.tx.insert(w).values({ organizationId: organization(ctx), programVersionId, kind, opensAt, closesAt, effectiveFrom,
    categories: categories ?? null, lifeEventId: lifeEventId ?? null }).returning();
  const window = row!;
  const invited = await ctx.tx.insert(e).values(roster.map(fact => ({ ...subjectOf(fact), windowId: window.id,
    organizationId: organization(ctx), details: { state: 'invited' as const, lines: [] } }))).returning();
  const subject = { kind: windowKind, id: window.id, legalEntityId };
  await schedule(ctx, windowDeadline, { subject, key: window.id, due: closesAt, payload: { windowId: window.id } });
  await publish(ctx, windowOpened, { subject, data: { windowId: window.id } });
  await recordAuditEvent(ctx, { action: 'compensation.choice_window.opened', subject, changes: [{ table: w, id: window.id, fields: [w.opensAt, w.closesAt, w.programVersionId] },
    ...invited.map(({ id }) => ({ table: e, id, fields: [e.details] }))] });
  return { ...window, electionIds: invited.map(({ id }) => id) };
}

export const openWindow = defineCommand('compensation.openWindow', async (ctx, input: WindowInput & { kind: 'annual' | 'new_hire'; relationshipIds: Id[] }) => {
  if (input.kind !== 'annual' && input.kind !== 'new_hire') refuseChoice('invalid_window_kind', 'invalid_input');
  return createWindow(ctx, input);
});

export const declareLifeEvent = defineCommand('compensation.declareLifeEvent', async (ctx, input: { relationshipId: Id; kind: typeof lifeKinds[number]; occurredOn: LocalDate; evidenceId: Id }) => {
  const occurredOn = LocalDate.parse(input.occurredOn);
  const [facts] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: occurredOn });
  if (!facts) refuseChoice('relationship_not_found', 'not_found');
  await authorize(ctx, { capability: OWN_CHOICES, selfOnly: true, subject: subjectOf(facts), classes: ['compensation'] });
  const { entity } = await choiceRules(ctx, facts.legalEntityId);
  if (!lifeKinds.includes(input.kind) || occurredOn < facts.start || (facts.end && occurredOn > facts.end) || occurredOn > today(ctx.clock, entity.timeZone)) {
    refuseChoice('invalid_life_event', 'invalid_input');
  }
  const evidence = await getDocument(ctx, { id: input.evidenceId });
  if (evidence.personId !== facts.personId || evidence.legalEntityId !== facts.legalEntityId || evidence.dataClass !== 'personal_identity') {
    refuseChoice('invalid_life_event_evidence', 'invalid_input');
  }
  const [row] = await ctx.tx.insert(l).values({ ...subjectOf(facts), organizationId: organization(ctx),
    details: { kind: input.kind, occurredOn, evidenceId: evidence.id } }).returning();
  await recordAuditEvent(ctx, { action: 'compensation.life_event.declared', subject: { kind: lifeEventKind, id: row!.id, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: facts.relationshipId },
    changes: [{ table: l, id: row!.id, fields: [l.details, l.state] }] });
  return { id: row!.id, state: row!.state, version: row!.version };
});

export const confirmLifeEvent = defineCommand('compensation.confirmLifeEvent', async (ctx, input: WindowInput & { lifeEventId: Id; categories: string[] }) => {
  const [event] = await ctx.tx.select().from(l).where(and(lifeMatch(ctx, input.lifeEventId), activeOnly(ctx, { activity: LIFE_ACTIVITY, person: l.personId, legalEntity: l.legalEntityId }))).for('update');
  if (!event) refuseChoice('life_event_not_found', 'not_found');
  await authorize(ctx, { capability: MANAGE_CHOICES, subject: subjectOf(event), classes: ['compensation', 'personal_identity'] });
  ctx.expectVersion(event.version);
  if (event.state !== 'declared') refuseChoice('life_event_already_confirmed');
  if (!input.categories.length || (await versionOf(ctx, input.programVersionId)).legalEntityId !== event.legalEntityId) refuseChoice('invalid_life_event_window', 'invalid_input');
  const window = await createWindow(ctx, { ...input, kind: 'life_event', relationshipIds: [event.relationshipId] });
  await ctx.tx.update(l).set({ state: 'confirmed', version: event.version + 1 }).where(lifeMatch(ctx, event.id));
  await recordAuditEvent(ctx, { action: 'compensation.life_event.confirmed', subject: { kind: lifeEventKind, id: event.id, personId: event.personId, legalEntityId: event.legalEntityId, employmentRelationshipId: event.relationshipId },
    changes: [{ table: l, id: event.id, fields: [l.state] }] });
  return window;
});

export const benefitLifeEvents = defineQuery('compensation.benefitLifeEvents', async (ctx, _input: Record<string, never>) => readWithAccess(ctx, {
  capability: MANAGE_CHOICES, subjectKind: lifeEventKind, subject: { person: l.personId, relationship: l.relationshipId, legalEntity: l.legalEntityId }, tables: l,
  query: ({ where, select }) => ctx.tx.select({ ...getTableColumns(l), ...select }).from(l).where(and(eq(l.organizationId, organization(ctx)), where,
    activeOnly(ctx, { activity: LIFE_ACTIVITY, person: l.personId, legalEntity: l.legalEntityId }))),
}));
