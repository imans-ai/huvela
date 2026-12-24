import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { accessContext, endAreaGrant, issueAreaGrant, linkedPersonOf, scopesOf } from '../../../kernel/access';
import type { AgendaSourceDefinition } from '../../../kernel/agenda';
import { recordAuditEvent, writeAccessLog } from '../../../kernel/audit';
import { packFor, portFor } from '../../../kernel/country';
import { defineCommand, defineQuery, type CommandContext, type OperationContext } from '../../../kernel/http';
import { defineSubjectKind, newId, type Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { checkEvidence, openAction, type Correction } from '../actions/operations';
import { permission, required, rule, tenant } from '../exposure/store';
import { committeePack, electionBallot } from './ports';
import { safetyCandidacy as c, safetyCommitteeMeeting as m, safetyCommitteeMember as s, safetyCommitteeTerm as t, safetyElection as e } from './schema';

export const committeeSeatKind = defineSubjectKind('safety_committee_seat');
export const committeeTermKind = defineSubjectKind('safety_committee_term');
export const committeeProfile = 'safety.committee_member';
export const committeePopulation = {
  code: 'safety.committee_seat',
  members: (ctx: OperationContext, ref: Readonly<Record<string, unknown>>) => sql`select ${s.personId}, ${s.relationshipId} from ${s} where ${tenant(ctx, s)} and ${s.id} = ${typeof ref.seatId === 'string' ? ref.seatId : null} and ${s.endOn} is null`,
};

const MANAGE = 'huvela.safety.committee_manage';
const VIEW = 'huvela.safety.committee_view';
type Term = typeof t.$inferSelect;

export async function structuralSite(ctx: OperationContext, establishmentId: Id, capability: Parameters<OperationContext['can']>[0]) {
  permission(ctx, capability);
  const site = await getEstablishment(ctx, { id: establishmentId });
  if (ctx.actor.kind !== 'machine') {
    const { scopes } = await scopesOf(ctx, { capability });
    if (!scopes.some(scope => scope.unitIds === null && (scope.legalEntityIds === null || scope.legalEntityIds.includes(site.legalEntityId)))) rule('safety_establishment_scope', 'no_access');
  }
  return site;
}

async function termOf(ctx: OperationContext, id: Id, lock = false) {
  const query = ctx.tx.select().from(t).where(and(tenant(ctx, t), eq(t.id, id)));
  return required((await (lock ? query.for('update') : query))[0], 'committee_term');
}

async function managedTerm(ctx: CommandContext, id: Id) {
  const term = await termOf(ctx, id, true);
  await structuralSite(ctx, term.establishmentId, MANAGE);
  return term;
}

async function audit(ctx: CommandContext, term: Term, action: string, record?: { table: typeof c | typeof e | typeof m | typeof s; id: Id }) {
  await recordAuditEvent(ctx, { action: `safety.committee.${action}`, subject: { kind: committeeTermKind, id: term.id, legalEntityId: term.legalEntityId },
    changes: record ? [{ ...record, fields: [record.table.id] }] : [{ table: t, id: term.id, fields: [t.sizing] }],
  });
}

async function rulesFor(ctx: OperationContext, entityId: Id, on: LocalDate) {
  const entity = await getLegalEntity(ctx, { id: entityId });
  return { rules: portFor(entity, committeePack, on).rules, release: packFor(entity).release };
}

export const openTerm = defineCommand('safety.openTerm', async (ctx, input: { establishmentId: Id; from: LocalDate; until: LocalDate; referenceOn?: LocalDate; headcount: number; riskGrade?: number }) => {
  const site = await structuralSite(ctx, input.establishmentId, MANAGE);
  const { from, until, headcount } = input;
  const on = input.referenceOn ?? from;
  if (!LocalDate.is(from) || !LocalDate.is(until) || !LocalDate.is(on) || on > from || until < from || !Number.isSafeInteger(headcount) || headcount < 0) rule('committee_term_input', 'invalid_input');
  const { rules, release } = await rulesFor(ctx, site.legalEntityId, on);
  if (rules && until !== LocalDate.addDays(LocalDate.addYears(from, 1), -1)) rule('committee_term_length');
  const riskGrade = input.riskGrade ?? null;
  const sizing = rules ? rules.size(riskGrade ?? 0, headcount) : { kind: 'committee' as const, holders: 0, substitutes: 0 };
  if (!sizing) rule('committee_sizing_unknown');
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`safety.committee:${ctx.organization.id}:${site.id}`}, 0))`);
  const overlap = await ctx.tx.select({ id: t.id }).from(t).where(and(tenant(ctx, t), eq(t.establishmentId, site.id), lte(t.from, until), gte(t.until, from))).limit(1);
  if (overlap.length) rule('committee_term_overlap');
  const [term] = await ctx.tx.insert(t).values({ organizationId: ctx.organization.id, establishmentId: site.id, legalEntityId: site.legalEntityId, from, until,
    sizing: { ...sizing, on, headcount, riskGrade, ruleVersion: rules?.version ?? null, packRelease: release },
  }).returning();
  await audit(ctx, term!, 'term_opened');
  return term!;
});

async function factsAt(ctx: OperationContext, siteId: Id, on: LocalDate) {
  return (await relationshipFacts(ctx, { on, predicates: [{ kind: 'establishment', values: [siteId] }] })).filter(fact => fact.start <= on && (fact.end === null || fact.end >= on));
}

export const openElection = defineCommand('safety.openElection', async (ctx, input: { termId: Id; noticeId?: Id }) => {
  const term = await managedTerm(ctx, input.termId);
  const { rules } = await rulesFor(ctx, term.legalEntityId, term.sizing.on);
  if (!rules || term.sizing.kind !== 'committee') rule('committee_election_unavailable');
  if ((await ctx.tx.select({ id: e.id }).from(e).where(and(tenant(ctx, e), eq(e.termId, term.id)))).length) rule('committee_election_exists');
  const calendar = rules.calendar(LocalDate.addDays(term.from, -1));
  const voterRoll = (await factsAt(ctx, term.establishmentId, calendar.vote)).filter(fact => rules.voterEligible(fact.kind)).map(fact => fact.relationshipId).sort();
  await checkEvidence(ctx, term.legalEntityId, input.noticeId ? [input.noticeId] : []);
  const [election] = await ctx.tx.insert(e).values({ organizationId: ctx.organization.id, termId: term.id, calendar, voterRoll, noticeId: input.noticeId, challenges: [] }).returning();
  await audit(ctx, term, 'election_opened', { table: e, id: election!.id });
  return election!;
});

async function electionForWrite(ctx: CommandContext, electionId: Id) {
  const row = required((await ctx.tx.select().from(e).where(and(tenant(ctx, e), eq(e.id, electionId))))[0], 'committee_election');
  const term = await managedTerm(ctx, row.termId);
  const election = required((await ctx.tx.select().from(e).where(and(tenant(ctx, e), eq(e.id, electionId))))[0], 'committee_election');
  const { rules } = await rulesFor(ctx, term.legalEntityId, term.sizing.on);
  if (!rules || rules.version !== term.sizing.ruleVersion) rule('committee_rules_unavailable');
  return { term, election, rules };
}

export const registerCandidacy = defineCommand('safety.registerCandidacy', async (ctx, input: { electionId: Id; relationshipId: Id; declaredOn: LocalDate }) => {
  const { term, election, rules } = await electionForWrite(ctx, input.electionId);
  const { calendar } = election;
  const entity = await getLegalEntity(ctx, { id: term.legalEntityId });
  if (election.result || !LocalDate.is(input.declaredOn) || input.declaredOn < calendar.nominationsOpen || input.declaredOn > calendar.nominationsClose || input.declaredOn > today(ctx.clock, entity.timeZone)) rule('committee_nominations_closed');
  const [fact] = await relationshipFacts(ctx, { on: input.declaredOn, relationshipIds: [input.relationshipId] });
  const previous = await ctx.tx.select({ id: t.id }).from(t).where(and(tenant(ctx, t), eq(t.establishmentId, term.establishmentId), lte(t.until, LocalDate.addDays(term.from, -1)))).orderBy(desc(t.until)).limit(2);
  let consecutive = 0;
  for (const prior of previous) {
    const [seat] = await ctx.tx.select({ id: s.id }).from(s).where(and(tenant(ctx, s), eq(s.termId, prior.id), eq(s.relationshipId, input.relationshipId), eq(s.seat, 'elected'))).limit(1);
    if (!seat) break;
    consecutive++;
  }
  if (!fact || fact.establishmentId !== term.establishmentId || !election.voterRoll.includes(input.relationshipId) || !rules.candidacyAllowed(fact.kind, consecutive)) rule('committee_candidate_ineligible');
  if ((await ctx.tx.select({ id: c.id }).from(c).where(and(tenant(ctx, c), eq(c.electionId, election.id), eq(c.relationshipId, input.relationshipId)))).length) rule('committee_candidate_already_registered');
  const [row] = await ctx.tx.insert(c).values({ organizationId: ctx.organization.id, ...input, seniorityFrom: fact.start, recordedAt: ctx.clock.now() }).returning();
  await audit(ctx, term, 'candidacy_recorded', { table: c, id: row!.id });
  return row!;
});

export const recordResult = defineCommand('safety.recordResult', async (ctx, input: { electionId: Id; on: LocalDate; turnout: number[]; votes: { relationshipId: Id; count: number }[]; minutesId: Id }) => {
  const { term, election, rules } = await electionForWrite(ctx, input.electionId);
  ctx.expectVersion(election.version);
  const candidates = await ctx.tx.select().from(c).where(and(tenant(ctx, c), eq(c.electionId, election.id)));
  const entity = await getLegalEntity(ctx, { id: term.legalEntityId });
  if (election.result || !LocalDate.is(input.on) || input.on < LocalDate.addDays(election.calendar.vote, Math.max(0, input.turnout.length - 1)) || input.on > today(ctx.clock, entity.timeZone)) rule('committee_result_date');
  const votes = new Map(input.votes.map(entry => [entry.relationshipId, entry.count]));
  if (votes.size !== input.votes.length || votes.size !== candidates.length || candidates.some(candidate => !votes.has(candidate.relationshipId)) || !electionBallot.tally(rules, election.voterRoll, input.turnout, input.votes)) rule('committee_tally_invalid');
  const ranked = candidates.filter(candidate => (votes.get(candidate.relationshipId) ?? 0) > 0)
    .sort((a, b) => (votes.get(b.relationshipId) ?? 0) - (votes.get(a.relationshipId) ?? 0) || a.seniorityFrom.localeCompare(b.seniorityFrom));
  if (ranked.some((row, index) => index > 0 && row.seniorityFrom === ranked[index - 1]?.seniorityFrom && votes.get(row.relationshipId) === votes.get(ranked[index - 1]!.relationshipId))) rule('committee_tie_unresolved');
  const holders = ranked.slice(0, term.sizing.holders).map(row => row.relationshipId);
  const substitutes = ranked.slice(term.sizing.holders, term.sizing.holders + term.sizing.substitutes).map(row => row.relationshipId);
  const result = { on: input.on, turnout: input.turnout, votes: input.votes, minutesId: input.minutesId, holders, substitutes };
  await checkEvidence(ctx, term.legalEntityId, [input.minutesId]);
  await ctx.tx.update(e).set({ result, version: election.version + 1 }).where(and(tenant(ctx, e), eq(e.id, election.id)));
  await audit(ctx, term, 'result_recorded', { table: e, id: election.id });
  return result;
});

export const recordElectionChallenge = defineCommand('safety.recordElectionChallenge', async (ctx, input: { electionId: Id; on: LocalDate; evidenceId: Id }) => {
  const { term, election } = await electionForWrite(ctx, input.electionId);
  ctx.expectVersion(election.version);
  if (!election.result || !LocalDate.is(input.on) || input.on < election.result.on || input.on > LocalDate.addDays(election.result.on, 30)) rule('committee_challenge_window');
  await checkEvidence(ctx, term.legalEntityId, [input.evidenceId]);
  await ctx.tx.update(e).set({ challenges: [...election.challenges, { on: input.on, evidenceId: input.evidenceId }], version: election.version + 1 }).where(and(tenant(ctx, e), eq(e.id, election.id)));
  await audit(ctx, term, 'challenge_recorded', { table: e, id: election.id });
});

export const seatMember = defineCommand('safety.seatMember', async (ctx, input: { termId: Id; relationshipId: Id; from: LocalDate; seat: 'employer' | 'elected'; place: 'holder' | 'substitute'; office?: 'president' | 'vice_president' | 'secretary' }) => {
  const term = await managedTerm(ctx, input.termId);
  const { seat, place, from, office } = input;
  if (!LocalDate.is(from) || from < term.from || from > term.until || !['employer', 'elected'].includes(seat) || !['holder', 'substitute'].includes(place) || (office && !['president', 'vice_president', 'secretary'].includes(office))) rule('committee_seat_input', 'invalid_input');
  const fact = (await factsAt(ctx, term.establishmentId, from)).find(row => row.relationshipId === input.relationshipId);
  if (!fact) rule('committee_seat_scope');
  const seats = await ctx.tx.select().from(s).where(and(tenant(ctx, s), eq(s.termId, term.id)));
  const occupied = seats.filter(row => row.endOn === null || row.endOn > from);
  if (occupied.some(row => row.personId === fact.personId || (office && row.office === office))) rule('committee_seat_occupied');
  if (term.sizing.kind === 'representative') {
    if (occupied.length || seat !== 'employer' || place !== 'holder' || office) rule('committee_representative_seat');
  }
  else if (term.sizing.ruleVersion) {
    const capacity = place === 'holder' ? term.sizing.holders : term.sizing.substitutes;
    if (occupied.filter(row => row.seat === seat && row.place === place).length >= capacity) rule('committee_seat_capacity');
    if (seat === 'elected') {
      const [election] = await ctx.tx.select().from(e).where(and(tenant(ctx, e), eq(e.termId, term.id)));
      const elected = place === 'holder' ? election?.result?.holders : election?.result?.substitutes;
      const promotion = place === 'holder' && seats.some(row => row.relationshipId === input.relationshipId && row.seat === 'elected' && row.place === 'substitute' && row.endOn !== null && row.endOn <= from);
      if (!elected?.includes(input.relationshipId) && !promotion) rule('committee_seat_not_elected');
    }
  }
  const id = newId();
  await ctx.tx.insert(s).values({ id, organizationId: ctx.organization.id, ...input, personId: fact.personId });
  const { grantId } = await issueAreaGrant(ctx, { holder: { personId: fact.personId }, profile: committeeProfile,
    population: { kind: committeePopulation.code, ref: { seatId: id } }, resource: { kind: committeeSeatKind, id },
    legalEntityId: term.legalEntityId, validFrom: from, validTo: LocalDate.addDays(term.until, 1), reason: 'Committee seat',
  });
  const [row] = await ctx.tx.update(s).set({ grantId }).where(and(tenant(ctx, s), eq(s.id, id))).returning();
  await audit(ctx, term, 'member_seated', { table: s, id });
  return row!;
});

export const endSeat = defineCommand('safety.endSeat', async (ctx, input: { id: Id; reason: string }) => {
  const previous = required((await ctx.tx.select().from(s).where(and(tenant(ctx, s), eq(s.id, input.id))))[0], 'committee_seat');
  const term = await managedTerm(ctx, previous.termId);
  const row = required((await ctx.tx.select().from(s).where(and(tenant(ctx, s), eq(s.id, input.id))))[0], 'committee_seat');
  ctx.expectVersion(row.version);
  const reason = input.reason.trim();
  if (!reason || row.endOn !== null) rule('committee_seat_end');
  const entity = await getLegalEntity(ctx, { id: term.legalEntityId });
  if (row.grantId) await endAreaGrant(ctx, { grantId: row.grantId, reason });
  await ctx.tx.update(s).set({ endOn: today(ctx.clock, entity.timeZone), reason, version: row.version + 1 }).where(and(tenant(ctx, s), eq(s.id, row.id)));
  await audit(ctx, term, 'seat_ended', { table: s, id: row.id });
});

export const saveMeeting = defineCommand('safety.saveMeeting', async (ctx, input: { termId: Id; on: LocalDate; topics: string[]; attendance: Id[]; guestReferences?: Id[]; minutesId?: Id; decisions?: Correction[] }) => {
  const term = await managedTerm(ctx, input.termId);
  if (!LocalDate.is(input.on) || input.on < term.from || input.on > term.until || !input.topics.length || input.topics.some(topic => !/^[a-z][a-z0-9_]{0,79}$/.test(topic))) rule('committee_meeting_input', 'invalid_input');
  const seats = await ctx.tx.select().from(s).where(and(tenant(ctx, s), eq(s.termId, term.id)));
  if (input.attendance.some(personId => !seats.some(row => row.personId === personId && row.from <= input.on && (row.endOn === null || row.endOn > input.on)))) rule('committee_attendance_member');
  await checkEvidence(ctx, term.legalEntityId, input.minutesId ? [input.minutesId] : []);
  const id = newId();
  const actionIds: Id[] = [];
  for (const decision of input.decisions ?? []) {
    const action = await openAction(ctx, { ...decision, establishmentId: term.establishmentId, origin: { kind: 'committee_meeting', ref: id } });
    actionIds.push(action.id);
  }
  const [row] = await ctx.tx.insert(m).values({ id, organizationId: ctx.organization.id, termId: term.id, on: input.on, topics: [...new Set(input.topics)], attendance: [...new Set(input.attendance)], guestReferences: input.guestReferences ?? [], minutesId: input.minutesId, acknowledgements: [], actionIds }).returning();
  await audit(ctx, term, 'meeting_recorded', { table: m, id });
  return row!;
});

export const acknowledgeMinutes = defineCommand('safety.acknowledgeMinutes', async (ctx, input: { meetingId: Id; paper?: { personId: Id; evidenceId: Id } }) => {
  const row = required((await ctx.tx.select().from(m).where(and(tenant(ctx, m), eq(m.id, input.meetingId))).for('update'))[0], 'committee_meeting');
  const term = await termOf(ctx, row.termId);
  ctx.expectVersion(row.version);
  const me = await linkedPersonOf(ctx);
  const personId = input.paper?.personId ?? me;
  if (input.paper) {
    await structuralSite(ctx, term.establishmentId, MANAGE);
    await checkEvidence(ctx, term.legalEntityId, [input.paper.evidenceId]);
  }
  else if (!(await mayRead(ctx, term))) rule('committee_minutes_scope', 'no_access');
  if (!personId || !row.minutesId || !row.attendance.includes(personId) || row.acknowledgements.some(entry => entry.personId === personId)) rule('committee_minutes_attendance');
  await ctx.tx.update(m).set({ version: row.version + 1, acknowledgements: [...row.acknowledgements, { personId, recordedAt: ctx.clock.now(), paperEvidenceId: input.paper?.evidenceId ?? null }] }).where(and(tenant(ctx, m), eq(m.id, row.id)));
  await audit(ctx, term, 'minutes_acknowledged', { table: m, id: row.id });
});

export async function mayRead(ctx: OperationContext, term: Pick<Term, 'establishmentId' | 'legalEntityId'>) {
  if (ctx.actor.kind === 'machine') return true;
  if (!ctx.can(VIEW)) return false;
  const access = await accessContext(ctx);
  const { scopes } = await scopesOf(ctx, { capability: VIEW });
  if (scopes.some(scope => scope.unitIds === null && (scope.legalEntityIds === null || scope.legalEntityIds.includes(term.legalEntityId))
    && access.grants.some(grant => grant.id === scope.grantId && grant.kind !== 'break_glass' && grant.dataClasses.includes('employment')))) return true;
  const allowed = access.grants.filter(grant => grant.resource?.kind === committeeSeatKind && grant.capabilities.includes(VIEW) && grant.dataClasses.includes('employment'));
  if (!allowed.length) return false;
  const seats = await ctx.tx.select({ grantId: s.grantId }).from(s).innerJoin(t, and(eq(t.id, s.termId), eq(t.organizationId, s.organizationId)))
    .where(and(tenant(ctx, s), eq(t.establishmentId, term.establishmentId)));
  const now = ctx.clock.now();
  return seats.some(row => allowed.some(grant => grant.id === row.grantId && grant.startsAt <= now && grant.endedAt === null && (grant.endsAt === null || now < grant.endsAt)));
}

export const committee = defineQuery('safety.committee', async (ctx, input: { establishmentId?: Id } = {}) => {
  permission(ctx, VIEW);
  const terms = await ctx.tx.select().from(t).where(and(tenant(ctx, t), input.establishmentId ? eq(t.establishmentId, input.establishmentId) : undefined)).orderBy(desc(t.from));
  const visible = [];
  for (const term of terms) {
    if (!(await mayRead(ctx, term))) continue;
    const members = await ctx.tx.select({ id: s.id, relationshipId: s.relationshipId, seat: s.seat, place: s.place, office: s.office, from: s.from, endOn: s.endOn }).from(s).where(and(tenant(ctx, s), eq(s.termId, term.id)));
    const meetings = await ctx.tx.select({ id: m.id, on: m.on, topics: m.topics, minutesId: m.minutesId, acknowledgementCount: sql<number>`jsonb_array_length(${m.acknowledgements})`, actionIds: m.actionIds }).from(m).where(and(tenant(ctx, m), eq(m.termId, term.id))).orderBy(m.on);
    const [election] = await ctx.tx.select({ id: e.id, calendar: e.calendar, noticeId: e.noticeId, minutesId: sql<Id | null>`${e.result}->>'minutesId'`, resultOn: sql<LocalDate | null>`${e.result}->>'on'` }).from(e).where(and(tenant(ctx, e), eq(e.termId, term.id)));
    await writeAccessLog(ctx, { allowedBy: { rule: 'safety.committee_scope' }, access: 'read', dataClasses: ['employment'], subjects: { kind: committeeTermKind, ids: [term.id] }, logAllClasses: true });
    const site = await getEstablishment(ctx, { id: term.establishmentId });
    visible.push({ id: term.id, establishmentId: term.establishmentId, establishmentName: site.attributes?.name ?? site.registrationFormatted, from: term.from, until: term.until, sizing: term.sizing, members, meetings, election: election ?? null });
  }
  return visible;
});

const steps = ['call', 'nominationsOpen', 'nominationsClose', 'vote', 'takesOffice'] as const;
export const committeeAgenda: AgendaSourceDefinition = {
  code: 'safety.committee', area: 'safety', families: ['safety'], authoritative: true,
  async items(ctx, { from, to, legalEntityIds }) {
    const rows = await ctx.tx.select({ term: t, election: e }).from(e)
      .innerJoin(t, and(eq(e.termId, t.id), eq(e.organizationId, t.organizationId)))
      .where(and(tenant(ctx, t), inArray(t.legalEntityId, legalEntityIds)));
    return { status: 'answered', items: rows.flatMap(({ term, election }) => steps.flatMap((step) => {
      const due = election.calendar[step];
      return due < from || due > to
        ? []
        : [{ key: `safety.committee:${election.id}:${step}`, family: 'safety', kind: 'milestone' as const,
            titleKey: `huvela.safetyCommittee.steps.${step}`, legalEntityId: term.legalEntityId, establishmentId: term.establishmentId, due,
            explanation: { ruleKey: 'huvela.safetyCommittee.election' }, completion: election.result && step !== 'takesOffice' ? 'done' as const : 'open' as const,
            link: `/huvela/safety/committee/elections/${election.id}`, dataClass: null,
          }];
    })) };
  },
};

export const protectionFindings = defineQuery('safety.protectionFindings', async (ctx, input: { relationshipId: Id; from: LocalDate; until: LocalDate }) => {
  const source = 'safety.committee';
  const unknown = [{ source, outcome: 'unknown' as const, code: 'committee_records_unavailable' }];
  const [fact] = await relationshipFacts(ctx, { on: input.from, relationshipIds: [input.relationshipId] });
  if (!fact || fact.establishmentId === 'unknown') return unknown;
  const { rules } = await rulesFor(ctx, fact.legalEntityId, input.from);
  if (!rules) return [];
  const history = await ctx.tx.select({ candidacy: c.declaredOn, calendar: e.calendar, result: e.result, termEnd: t.until }).from(c)
    .innerJoin(e, and(eq(c.electionId, e.id), eq(c.organizationId, e.organizationId)))
    .innerJoin(t, and(eq(e.termId, t.id), eq(e.organizationId, t.organizationId)))
    .where(and(tenant(ctx, c), eq(c.relationshipId, input.relationshipId), lte(c.declaredOn, input.until)));
  const findings = history.flatMap((row) => {
    const elected = !!row.result && [...row.result.holders, ...row.result.substitutes].includes(input.relationshipId);
    const window = rules.protectionWindow({ candidacy: row.candidacy, election: row.result?.on ?? LocalDate.max(row.calendar.vote, input.until), termEnd: row.termEnd, elected });
    return window.until >= input.from ? [{ source, outcome: (elected ? 'block' : 'review') as 'block' | 'review', code: elected ? 'elected_committee_member' : 'committee_candidate', ...window }] : [];
  });
  if (findings.length) return findings;
  const known = await ctx.tx.select({ id: t.id }).from(t).leftJoin(e, and(eq(e.termId, t.id), eq(e.organizationId, t.organizationId)))
    .where(and(tenant(ctx, t), eq(t.establishmentId, fact.establishmentId), lte(t.from, input.from), gte(t.until, input.until), sql`(${t.sizing}->>'kind' = 'representative' or ${e.result} is not null)`)).limit(1);
  return known.length ? [{ source, outcome: 'clear' as const, code: 'no_committee_protection' }] : unknown;
});
