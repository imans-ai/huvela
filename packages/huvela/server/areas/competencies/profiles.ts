/**
 * Competency Profiles (ADR 0103): the expected level of each competency by scope, effective-dated.
 * One profile per scope; its row set is the Timeline `competencies.profile`, so a change can be
 * dated in the future and the past stays as it was believed.
 *
 * `resolveProfile` hides the resolution: the union of the competencies of every scope matching the
 * relationship on the date (its Job, the Job's family and level, whether it manages others), the most
 * specific expected level winning in a fixed order, each row's source returned. Retired competencies
 * are skipped.
 */
import { and, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { type Id, newId } from '../../kernel/ids';
import { UNKNOWN, people, relationshipFacts } from '../../kernel/people-port';
import { LocalDate } from '../../kernel/time';
import { defineTimeline } from '../../kernel/timeline';
import { type JobFamilyView, type JobLevelView, type JobView, listJobFamilies, listJobLevels, listJobs } from '../org';
import {
  type ProfileRowSet, type ResolvedExpectation, type Scope, type ScopeFacts, SCOPE_PRECEDENCE, resolveExpectations, rowSetIssue, scopeKey,
  scopeShapeIssue,
} from './domain/profile';
import { competenciesToday, competencyProfileKind, notFound, refuse } from './kinds';
import { type CompetencyVersionView, currentVersions } from './library';
import { type LocalizedText, type ScopeKind, type StoredExpectation, competenciesProfile, competenciesProfileVersion } from './schema';

export const profileTimeline = defineTimeline({
  name: 'competencies.profile',
  table: competenciesProfileVersion,
  subject: competencyProfileKind,
});

export interface ScopeInput {
  readonly kind: ScopeKind;
  readonly refId?: Id | null;
  readonly secondRefId?: Id | null;
}

export interface SaveProfileRowsInput {
  readonly scope: ScopeInput;
  /** Every competency of the scope with its expected level; a competency left out is no longer expected from `validFrom`. */
  readonly rows: readonly { readonly competencyId: Id; readonly expectedLevel: number }[];
  readonly validFrom: LocalDate;
  /** `change` (default) from `validFrom`; `correction` replaces what was recorded, with a reason. */
  readonly kind?: 'change' | 'correction';
  readonly reason?: string | null;
}

/** One expected level as a screen shows it. */
export interface ExpectationView {
  readonly competencyId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly versionId: Id;
  readonly scaleVersionId: Id;
  readonly expectedLevel: number;
  /** The name of the expected level on the competency's scale; `null` when the level is beyond it. */
  readonly levelName: LocalizedText | null;
  readonly levelCount: number;
}

export interface ScopeView extends Scope {
  /**
   * What the scope names, from `org`: the Job's title, the Job Family's or Job Level's name, or
   * "family · level"; `null` for the organisation and leadership scopes.
   */
  readonly label: string | null;
}

export interface ProfileView {
  readonly id: Id;
  readonly scope: ScopeView;
  readonly version: number;
  readonly on: LocalDate;
  /** The row set in force on `on`; empty before the profile's first row. */
  readonly rows: readonly ExpectationView[];
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /** The first later date a new row set starts, if one is recorded. */
  readonly nextChangeOn: LocalDate | null;
  readonly history: readonly { readonly from: LocalDate; readonly to: LocalDate | null; readonly kind: 'change' | 'correction'; readonly reason: string | null; readonly count: number }[];
}

export interface ResolvedEntry extends ExpectationView {
  readonly source: { readonly profileId: Id; readonly scope: ScopeView; readonly validFrom: LocalDate };
  readonly overridden: readonly { readonly profileId: Id; readonly scope: ScopeView; readonly expectedLevel: number }[];
}

export interface ResolvedProfile {
  readonly on: LocalDate;
  readonly facts: ScopeFacts;
  /** By scope precedence of the source, then by competency code. */
  readonly entries: readonly ResolvedEntry[];
}

type ProfileRowDb = typeof competenciesProfile.$inferSelect;

const scopeOf = (row: ProfileRowDb): Scope => ({ kind: row.scopeKind, refId: row.refId ?? null, secondRefId: row.secondRefId ?? null });

async function allProfiles(ctx: OperationContext): Promise<ProfileRowDb[]> {
  return ctx.tx.select().from(competenciesProfile).where(eq(competenciesProfile.organizationId, ctx.organization.id));
}

/** The Jobs, Job Families and Job Levels of `org` on a date, inactive ones included, to name and check scopes. */
interface Architecture {
  readonly jobs: ReadonlyMap<Id, JobView>;
  readonly families: ReadonlyMap<Id, JobFamilyView>;
  readonly levels: ReadonlyMap<Id, JobLevelView>;
}

async function architectureOn(ctx: OperationContext, on: LocalDate): Promise<Architecture> {
  const [jobs, families, levels] = [
    await listJobs(ctx, { on, includeInactive: true }),
    await listJobFamilies(ctx, { on, includeInactive: true }),
    await listJobLevels(ctx, { on, includeInactive: true }),
  ];
  return {
    jobs: new Map(jobs.map(job => [job.id, job])),
    families: new Map(families.map(family => [family.id, family])),
    levels: new Map(levels.map(level => [level.id, level])),
  };
}

function scopeLabel(scope: Scope, org: Architecture): string | null {
  if (!scope.refId) return null;
  switch (scope.kind) {
    case 'job':
      return org.jobs.get(scope.refId)?.title ?? null;
    case 'job_family':
      return org.families.get(scope.refId)?.name ?? null;
    case 'job_level':
      return org.levels.get(scope.refId)?.name ?? null;
    case 'family_level': {
      const family = org.families.get(scope.refId)?.name;
      const level = scope.secondRefId ? org.levels.get(scope.secondRefId)?.name : undefined;
      return family && level ? `${family} · ${level}` : family ?? level ?? null;
    }
    default:
      return null;
  }
}

function scopeView(scope: Scope, org: Architecture): ScopeView {
  return { ...scope, label: scopeLabel(scope, org) };
}

function expectationView(row: StoredExpectation, current: { competency: { code: string }; version: CompetencyVersionView }): ExpectationView {
  const level = current.version.levels.find(candidate => candidate.level === row.expectedLevel);
  return {
    competencyId: row.competencyId as Id,
    code: current.competency.code,
    name: current.version.name,
    versionId: current.version.id,
    scaleVersionId: current.version.scaleVersionId,
    expectedLevel: row.expectedLevel,
    levelName: level?.name ?? null,
    levelCount: current.version.levels.length,
  };
}

/** The row sets of every profile on a date, for the resolution. */
async function rowSetsOn(ctx: OperationContext, on: LocalDate): Promise<ProfileRowSet[]> {
  const profiles = await allProfiles(ctx);
  const readings = await profileTimeline.atMany(ctx, { subjectIds: profiles.map(profile => profile.id), date: on });
  const sets: ProfileRowSet[] = [];
  for (const profile of profiles) {
    const reading = readings.get(profile.id);
    if (!reading || reading.state !== 'known') continue;
    sets.push({
      profileId: profile.id,
      scope: scopeOf(profile),
      rowId: reading.id,
      validFrom: reading.from,
      rows: reading.value.rows.map(row => ({ competencyId: row.competencyId as Id, expectedLevel: row.expectedLevel })),
    });
  }
  return sets;
}

// ---------------------------------------------------------------------------------------------
// Command

function checkedScope(input: ScopeInput): Scope {
  const scope: Scope = { kind: input.kind, refId: input.refId ?? null, secondRefId: input.secondRefId ?? null };
  const issue = scopeShapeIssue(scope);
  if (issue) throw refuse('invalid_input', `scope_${issue}`, ['scope']);
  return scope;
}

/**
 * Refuses a scope that names a Job, Job Family or Job Level `org` does not offer on `validFrom`
 * (O1). A family group (a family other families name as parent) is no scope: Jobs belong to the
 * families inside it.
 */
async function checkScopeReference(ctx: CommandContext, scope: Scope, on: LocalDate): Promise<void> {
  if (!scope.refId) return;
  const org = await architectureOn(ctx, on);
  if (scope.kind === 'job') {
    if (!org.jobs.get(scope.refId)?.active) throw refuse('invalid_input', 'scope_job_unknown', ['scope', 'refId']);
    return;
  }
  const familyId = scope.kind === 'job_family' || scope.kind === 'family_level' ? scope.refId : null;
  const levelId = scope.kind === 'job_level' ? scope.refId : scope.kind === 'family_level' ? scope.secondRefId : null;
  if (familyId !== null) {
    const family = org.families.get(familyId);
    if (!family || !family.active) throw refuse('invalid_input', 'scope_family_unknown', ['scope', 'refId']);
    if (family.isGroup) throw refuse('invalid_input', 'scope_family_group', ['scope', 'refId']);
  }
  if (levelId !== null && !org.levels.get(levelId)?.active) {
    throw refuse('invalid_input', 'scope_level_unknown', ['scope', scope.kind === 'family_level' ? 'secondRefId' : 'refId']);
  }
}

async function checkedRows(ctx: CommandContext, rows: SaveProfileRowsInput['rows']): Promise<StoredExpectation[]> {
  const issue = rowSetIssue(rows);
  if (issue) throw refuse('invalid_input', issue.issue, ['rows', issue.index]);
  const current = await currentVersions(ctx, rows.map(row => row.competencyId));
  return rows.map((row, index) => {
    const found = current.get(row.competencyId);
    if (!found) throw refuse('invalid_input', 'competency_unknown', ['rows', index, 'competencyId']);
    if (found.competency.state === 'retired') throw refuse('domain_rule_violated', 'competency_retired', ['rows', index, 'competencyId']);
    if (row.expectedLevel > found.version.levels.length) throw refuse('invalid_input', 'level_beyond_scale', ['rows', index, 'expectedLevel'], { max: String(found.version.levels.length) });
    return { competencyId: row.competencyId, expectedLevel: row.expectedLevel };
  });
}

/**
 * Saves the expected levels of one scope from a date: the profile of the scope is created the first
 * time; the row set is a Change from `validFrom` (or a Correction of what was recorded). Send the
 * version of the profile last read when it exists.
 */
export const saveProfileRows = defineCommand('competencies.saveProfileRows', async (ctx, input: SaveProfileRowsInput): Promise<ProfileView> => {
  const scope = checkedScope(input.scope);
  const validFrom = LocalDate.parse(input.validFrom);
  await checkScopeReference(ctx, scope, validFrom);
  const rows = await checkedRows(ctx, input.rows);
  const key = scopeKey(scope);
  const [existing] = await ctx.tx.select().from(competenciesProfile)
    .where(and(eq(competenciesProfile.organizationId, ctx.organization.id), eq(competenciesProfile.scopeKey, key)))
    .for('update');
  let profileId: Id;
  if (existing) {
    ctx.expectVersion(existing.version);
    profileId = existing.id;
    await ctx.tx.update(competenciesProfile).set({ version: sql`${competenciesProfile.version} + 1` }).where(eq(competenciesProfile.id, existing.id));
  }
  else {
    ctx.expectVersion(0);
    profileId = newId();
    await ctx.tx.insert(competenciesProfile).values({
      id: profileId,
      organizationId: ctx.organization.id,
      scopeKind: scope.kind,
      refId: scope.refId,
      secondRefId: scope.secondRefId,
      scopeKey: key,
    });
    await recordAuditEvent(ctx, { action: 'competencies.profile.created', subject: { kind: competencyProfileKind, id: profileId } });
  }
  const reason = input.reason?.trim() || null;
  if (input.kind === 'correction') {
    if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
    await profileTimeline.correct(ctx, { subjectId: profileId, from: validFrom, value: { rows }, reason });
  }
  else {
    const history = await profileTimeline.history(ctx, { subjectId: profileId });
    if (history.knownFrom !== null && LocalDate.isBefore(validFrom, history.knownFrom)) {
      throw refuse('domain_rule_violated', 'before_profile_start', ['validFrom'], { from: history.knownFrom });
    }
    await profileTimeline.change(ctx, { subjectId: profileId, from: validFrom, value: { rows }, ...(reason ? { reason } : {}) });
  }
  return profileOf(ctx, { id: profileId, on: validFrom });
});

// ---------------------------------------------------------------------------------------------
// Queries

async function viewOf(ctx: OperationContext, row: ProfileRowDb, on: LocalDate, org: Architecture): Promise<ProfileView> {
  const history = await profileTimeline.history(ctx, { subjectId: row.id });
  const inForce = history.rows.find(entry => !LocalDate.isAfter(entry.from, on) && (entry.to === null || LocalDate.isBefore(on, entry.to))) ?? null;
  const stored = inForce?.value.rows ?? [];
  const current = await currentVersions(ctx, stored.map(entry => entry.competencyId as Id));
  const rows: ExpectationView[] = [];
  for (const entry of stored) {
    const found = current.get(entry.competencyId as Id);
    if (found) rows.push(expectationView(entry, found));
  }
  const next = history.rows.map(entry => entry.from).filter(from => LocalDate.isAfter(from, on)).sort()[0] ?? null;
  return {
    id: row.id,
    scope: scopeView(scopeOf(row), org),
    version: row.version,
    on,
    rows: rows.sort((a, b) => a.code.localeCompare(b.code)),
    from: inForce?.from ?? null,
    to: inForce?.to ?? null,
    nextChangeOn: next,
    history: history.rows.map(entry => ({ from: entry.from, to: entry.to, kind: entry.kind, reason: entry.reason, count: entry.value.rows.length })),
  };
}

/** One profile on a date (today by default), with its history. */
export const profileOf = defineQuery('competencies.profile', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<ProfileView> => {
  const on = input.on ? LocalDate.parse(input.on) : competenciesToday(ctx);
  const [row] = await ctx.tx.select().from(competenciesProfile)
    .where(and(eq(competenciesProfile.organizationId, ctx.organization.id), eq(competenciesProfile.id, input.id)));
  if (!row) throw notFound('competency_profile');
  return viewOf(ctx, row, on, await architectureOn(ctx, on));
});

/** Every profile on a date, the least specific scope first (organisation, leadership, then families, levels and Jobs). */
export const profiles = defineQuery('competencies.profiles', async (ctx, input: { on?: LocalDate | null }): Promise<ProfileView[]> => {
  const on = input.on ? LocalDate.parse(input.on) : competenciesToday(ctx);
  const org = await architectureOn(ctx, on);
  const views: ProfileView[] = [];
  for (const row of await allProfiles(ctx)) views.push(await viewOf(ctx, row, on, org));
  const rank = (kind: ScopeKind) => -SCOPE_PRECEDENCE.indexOf(kind);
  return views.sort((a, b) => rank(a.scope.kind) - rank(b.scope.kind) || (a.scope.label ?? '').localeCompare(b.scope.label ?? ''));
});

async function resolved(ctx: OperationContext, facts: ScopeFacts, on: LocalDate): Promise<ResolvedProfile> {
  const sets = await rowSetsOn(ctx, on);
  const expectations: ResolvedExpectation[] = resolveExpectations(sets, facts);
  const current = await currentVersions(ctx, expectations.map(entry => entry.competencyId));
  const org = await architectureOn(ctx, on);
  const entries: ResolvedEntry[] = [];
  for (const expectation of expectations) {
    const found = current.get(expectation.competencyId);
    if (!found || found.competency.state === 'retired') continue;
    entries.push({
      ...expectationView({ competencyId: expectation.competencyId, expectedLevel: expectation.expectedLevel }, found),
      source: { profileId: expectation.source.profileId, scope: scopeView(expectation.source.scope, org), validFrom: LocalDate.parse(expectation.source.validFrom) },
      overridden: expectation.overridden.map(source => ({ profileId: source.profileId, scope: scopeView(source.scope, org), expectedLevel: source.expectedLevel })),
    });
  }
  const rank = (entry: ResolvedEntry) => SCOPE_PRECEDENCE.indexOf(entry.source.scope.kind);
  return { on, facts, entries: entries.sort((a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code)) };
}

/** The family and level of a Job on a date, from `org`. */
function jobFacts(jobs: ReadonlyMap<Id, JobView>, jobId: Id | null): Pick<ScopeFacts, 'jobId' | 'familyId' | 'levelId'> {
  const job = jobId ? jobs.get(jobId) : undefined;
  return { jobId, familyId: job?.familyId ?? null, levelId: job?.levelId ?? null };
}

async function jobsOn(ctx: OperationContext, on: LocalDate): Promise<Map<Id, JobView>> {
  return new Map((await listJobs(ctx, { on, includeInactive: true })).map(job => [job.id, job]));
}

/**
 * The scope facts of a relationship on a date, through the people port: its Job, the Job's family
 * and level (`org`), and whether it manages people on the date. `null` when the relationship does
 * not exist; `inForce: false` when it exists but is not in force on the date.
 */
export async function relationshipScopeFacts(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<(ScopeFacts & { inForce: boolean }) | null> {
  const employment = await people(ctx).employment(ctx, { relationshipId });
  if (!employment) return null;
  const [facts] = await relationshipFacts(ctx, { on, relationshipIds: [relationshipId] });
  if (!facts) return { jobId: null, familyId: null, levelId: null, leads: false, inForce: false };
  const jobId = facts.jobId === UNKNOWN ? null : facts.jobId;
  return { ...jobFacts(await jobsOn(ctx, on), jobId), leads: facts.managesPeople, inForce: true };
}

/**
 * The resolved Competency Profile of a relationship on a date: each competency with its expected
 * level and the scope it came from. About a relationship the caller has already decided access for
 * (its own subject): it returns no assessed level, only what the relationship's Job and role expect.
 */
export const resolveProfile = defineQuery('competencies.resolveProfile', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ResolvedProfile> => {
  const date = LocalDate.parse(input.date);
  const facts = await relationshipScopeFacts(ctx, input.relationshipId, date);
  if (!facts) throw notFound('employment_relationship');
  const scope: ScopeFacts = { jobId: facts.jobId, familyId: facts.familyId, levelId: facts.levelId, leads: facts.leads };
  if (!facts.inForce) return { on: date, facts: scope, entries: [] };
  return resolved(ctx, scope, date);
});

/** The profile a Job expects on a date, for the Job and profiles pages; `leads` adds the leadership scope. */
export const resolveForJob = defineQuery('competencies.resolveForJob', async (ctx, input: { jobId: Id; on?: LocalDate | null; leads?: boolean }): Promise<ResolvedProfile> => {
  const on = input.on ? LocalDate.parse(input.on) : competenciesToday(ctx);
  const jobs = await jobsOn(ctx, on);
  if (!jobs.has(input.jobId)) throw refuse('invalid_input', 'scope_job_unknown', ['jobId']);
  return resolved(ctx, { ...jobFacts(jobs, input.jobId), leads: input.leads ?? false }, on);
});
