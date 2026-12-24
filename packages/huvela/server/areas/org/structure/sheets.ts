/**
 * The import sheets of job architecture (ADR 0018), registered with the `import` kernel from the
 * group's composition part:
 *
 * - `org.job_families`: families and family groups by code, a group named by its code; a group
 *   created by the same file comes on an earlier line. Undone by removing what the run created.
 * - `org.job_levels`: levels by code, with their Career Track and rank, unique in the track across
 *   the file and what exists. Undone the same way.
 * - `org.job_architecture`: the family, level and description of Jobs that already exist, by Job
 *   code, as a version from the run's cutover date. A level change of a Job with holders needs the
 *   reason column. It only updates, so a run that used it is not reverted (corrections are
 *   ordinary edits).
 *
 * Each plan is made of this group's own commands and checks every rule those commands check, so
 * the preview shows what the commit would refuse. No column holds personal data.
 */
import { catalogItems } from '../../../kernel/catalog';
import type { OperationContext } from '../../../kernel/http';
import { type Id, newId } from '../../../kernel/ids';
import {
  type CellValue, type ExistingRecord, type RecordRef, type RowIssue, type RowPlan, type SheetColumn, type SheetDefinition, type StagedRow,
  classifyRow, commandStep, planRows,
} from '../../../kernel/import';
import { LocalDate } from '../../../kernel/time';
import { familyParentProblem, rankHolder } from './domain/architecture';
import {
  type JobFamilyView, type JobLevelView, discardJobFamily, discardJobLevel, listJobFamilies, listJobLevels, orgJobFamilyKind, orgJobLevelKind,
  saveJobFamily, saveJobLevel,
} from './job-architecture';
import { type JobView, listJobs, saveJob } from './jobs';
import { jobEducationLevel, orgJobKind, usageOf } from './kinds';
import { CAREER_TRACKS, type CareerTrack, type JobRequirements, REQUIREMENT_STRENGTHS, type RequirementStrength } from './schema';

export const JOB_FAMILIES_SHEET = 'org.job_families';
export const JOB_LEVELS_SHEET = 'org.job_levels';
export const JOB_ARCHITECTURE_SHEET = 'org.job_architecture';

const HEADERS = 'huvela.org.structure.import.columns';
const ISSUES = 'huvela.org.structure.import.issues';
const ERRORS = 'huvela.org.structure.errors';

const column = (code: string, type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn =>
  ({ code, type, dataClass: null, headerKey: `${HEADERS}.${code}`, ...extra });

const text = (value: CellValue | undefined): string | null => (value === null || value === undefined ? null : String(value));
const code = (value: CellValue | undefined): string | null => text(value)?.trim().toUpperCase() || null;
const whole = (value: CellValue | undefined): number | null => (typeof value === 'number' ? value : null);
const date = (value: CellValue | undefined): LocalDate | null => (typeof value === 'string' && LocalDate.is(value) ? value : null);
const issue = (columnCode: string | null, key: string, params?: Record<string, string | number>): RowPlan =>
  ({ issues: [{ column: columnCode, code: key, severity: 'error', ...(params ? { params } : {}) } satisfies RowIssue] });

// ---------------------------------------------------------------------------------------------
// Job Families

const FAMILY_COLUMNS: readonly SheetColumn[] = [
  column('code', 'text', { required: true, maxLength: 32 }),
  column('name', 'text', { required: true, maxLength: 200 }),
  column('description', 'text', { maxLength: 2000 }),
  column('group_code', 'text', { maxLength: 32 }),
  column('active_from', 'date'),
  column('active_until', 'date'),
];

const familyRef = (family: JobFamilyView): RecordRef => ({ kind: orgJobFamilyKind, id: family.id, version: family.version });

export const jobFamiliesSheet: SheetDefinition = {
  code: JOB_FAMILIES_SHEET,
  module: 'org',
  labelKey: 'huvela.org.structure.import.sheets.job_families',
  columns: FAMILY_COLUMNS,
  matchKeys: ['code'],
  async plan(ctx, rows, context) {
    const existing = await listJobFamilies(ctx, { includeInactive: true });
    const records: ExistingRecord<JobFamilyView>[] = existing.map(family => ({
      ref: family,
      values: {
        code: family.code,
        name: family.name,
        description: family.description,
        group_code: existing.find(other => other.id === family.parentId)?.code ?? null,
        active_from: family.activeFrom,
        active_until: family.activeUntil,
      },
    }));
    // Every family of the file gets its id now, so a family can name a group created earlier in it.
    const idOf = new Map(existing.map(family => [family.code, family.id]));
    const lineOf = new Map<string, number>();
    rows.forEach((row, index) => {
      const rowCode = code(row.values.code);
      if (rowCode === null) return;
      if (!idOf.has(rowCode)) idOf.set(rowCode, newId());
      lineOf.set(rowCode, index);
    });
    const parentOf = (row: StagedRow, current: Id | null): Id | null | 'unknown' => {
      const groupCode = code(row.values.group_code);
      if (groupCode === null) return current;
      return idOf.get(groupCode) ?? 'unknown';
    };
    const nodes = new Map<string, { id: string; parentId: string | null }>(existing.map(family => [family.id, { id: family.id, parentId: family.parentId }]));
    for (const row of rows) {
      const id = idOf.get(code(row.values.code) ?? '');
      if (!id) continue;
      const before = (nodes.get(id)?.parentId ?? null) as Id | null;
      const parent = parentOf(row, before);
      nodes.set(id, { id, parentId: parent === 'unknown' ? null : parent });
    }
    return planRows(rows, async (row): Promise<RowPlan> => {
      const rowCode = code(row.values.code)!;
      const id = idOf.get(rowCode)!;
      const outcome = classifyRow({ matchKeys: ['code'], columns: FAMILY_COLUMNS.map(item => item.code), values: { ...row.values, code: rowCode, group_code: code(row.values.group_code) }, existing: records });
      const current = outcome.action === 'create' ? null : outcome.existing.ref;
      const parentId = parentOf(row, current?.parentId ?? null);
      if (parentId === 'unknown') return issue('group_code', `${ERRORS}.job_family_unknown`);
      const groupCode = code(row.values.group_code);
      if (groupCode !== null && !existing.some(family => family.code === groupCode) && (lineOf.get(groupCode) ?? 0) > rows.indexOf(row)) {
        return issue('group_code', `${ISSUES}.group_later`);
      }
      const problem = familyParentProblem([...nodes.values()], { id, parentId });
      if (problem) return issue('group_code', `${ERRORS}.${problem}`);
      // An empty optional cell leaves the value as it is (`undefined` keeps it in the command).
      const input = {
        code: rowCode,
        name: text(row.values.name)!,
        description: text(row.values.description) ?? current?.description ?? null,
        parentId,
        activeFrom: date(row.values.active_from) ?? undefined,
        activeUntil: date(row.values.active_until) ?? undefined,
      };
      if (outcome.action === 'create') {
        return {
          action: 'create',
          step: commandStep(saveJobFamily, { ...input, newId: id, activeFrom: input.activeFrom ?? context.cutoverDate }, { created: view => familyRef(view) }),
        };
      }
      const ref = familyRef(outcome.existing.ref);
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref };
      return { action: 'update', ref, changes: outcome.changes, step: commandStep(saveJobFamily, { ...input, id: ref.id }, { options: { expectedVersion: ref.version ?? undefined } }) };
    });
  },
  undo: record => commandStep(discardJobFamily, { id: record.id }),
};

// ---------------------------------------------------------------------------------------------
// Job Levels

const LEVEL_COLUMNS: readonly SheetColumn[] = [
  column('code', 'text', { required: true, maxLength: 32 }),
  column('name', 'text', { required: true, maxLength: 200 }),
  column('track', 'option', { required: true, options: CAREER_TRACKS }),
  column('rank', 'integer', { required: true }),
  column('comparable_rank', 'integer'),
  column('scope_text', 'text', { maxLength: 2000 }),
  column('active_from', 'date'),
  column('active_until', 'date'),
];

const levelRef = (level: JobLevelView): RecordRef => ({ kind: orgJobLevelKind, id: level.id, version: level.version });
const trackOf = (value: CellValue | undefined): CareerTrack => (CAREER_TRACKS as readonly string[]).includes(String(value)) ? String(value) as CareerTrack : 'individual_contributor';

export const jobLevelsSheet: SheetDefinition = {
  code: JOB_LEVELS_SHEET,
  module: 'org',
  labelKey: 'huvela.org.structure.import.sheets.job_levels',
  columns: LEVEL_COLUMNS,
  matchKeys: ['code'],
  async plan(ctx, rows, context) {
    const existing = await listJobLevels(ctx, { includeInactive: true });
    const records: ExistingRecord<JobLevelView>[] = existing.map(level => ({
      ref: level,
      values: {
        code: level.code,
        name: level.name,
        track: level.track,
        rank: level.rankInTrack,
        comparable_rank: level.comparableRank,
        scope_text: level.scopeText,
        active_from: level.activeFrom,
        active_until: level.activeUntil,
      },
    }));
    // The ranks every level would hold after the run, to find two levels on one rank.
    const finalRanks = new Map<string, { id: string; track: string; rankInTrack: number }>(existing.map(level => [level.code, { id: level.id, track: level.track, rankInTrack: level.rankInTrack }]));
    for (const row of rows) {
      const rowCode = code(row.values.code);
      if (rowCode === null) continue;
      finalRanks.set(rowCode, { id: finalRanks.get(rowCode)?.id ?? `new:${rowCode}`, track: trackOf(row.values.track), rankInTrack: whole(row.values.rank) ?? 0 });
    }
    return planRows(rows, async (row): Promise<RowPlan> => {
      const rowCode = code(row.values.code)!;
      const track = trackOf(row.values.track);
      const rankInTrack = whole(row.values.rank)!;
      const outcome = classifyRow({ matchKeys: ['code'], columns: LEVEL_COLUMNS.map(item => item.code), values: { ...row.values, code: rowCode }, existing: records });
      const current = outcome.action === 'create' ? null : outcome.existing.ref;
      const holder = rankHolder([...finalRanks.values()], { id: finalRanks.get(rowCode)!.id, track, rankInTrack });
      if (holder) return issue('rank', `${ERRORS}.duplicate_job_level_rank`, { rank: rankInTrack });
      if (current?.rankLocked && (current.track !== track || current.rankInTrack !== rankInTrack)) return issue('rank', `${ERRORS}.job_level_rank_locked`);
      const input = {
        code: rowCode,
        name: text(row.values.name)!,
        track,
        rankInTrack,
        comparableRank: whole(row.values.comparable_rank) ?? current?.comparableRank ?? null,
        scopeText: text(row.values.scope_text) ?? current?.scopeText ?? null,
        activeFrom: date(row.values.active_from) ?? undefined,
        activeUntil: date(row.values.active_until) ?? undefined,
      };
      if (outcome.action === 'create') {
        return {
          action: 'create',
          step: commandStep(saveJobLevel, { ...input, newId: newId(), activeFrom: input.activeFrom ?? context.cutoverDate }, { created: view => levelRef(view) }),
        };
      }
      const ref = levelRef(outcome.existing.ref);
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref };
      return { action: 'update', ref, changes: outcome.changes, step: commandStep(saveJobLevel, { ...input, id: ref.id }, { options: { expectedVersion: ref.version ?? undefined } }) };
    });
  },
  undo: record => commandStep(discardJobLevel, { id: record.id }),
};

// ---------------------------------------------------------------------------------------------
// The architecture of existing Jobs

const ARCHITECTURE_COLUMNS: readonly SheetColumn[] = [
  column('job_code', 'text', { required: true, maxLength: 32 }),
  column('family_code', 'text', { maxLength: 32 }),
  column('level_code', 'text', { maxLength: 32 }),
  column('summary', 'text', { maxLength: 2000 }),
  column('responsibilities', 'text', { maxLength: 15000 }),
  column('education_code', 'text', { maxLength: 64 }),
  column('education_strength', 'option', { options: REQUIREMENT_STRENGTHS }),
  column('experience_months', 'integer'),
  column('experience_strength', 'option', { options: REQUIREMENT_STRENGTHS }),
  column('working_conditions', 'text', { maxLength: 2000 }),
  column('reason', 'text', { maxLength: 500 }),
];

/** The values the file compares; `reason` is how the change is recorded, not a value of the Job. */
const COMPARED = ARCHITECTURE_COLUMNS.map(item => item.code).filter(item => item !== 'reason');

/** Responsibilities in one cell: one per line, or separated by `|`. */
const responsibilitiesOf = (value: CellValue | undefined): string[] | null => {
  const cell = text(value);
  return cell === null ? null : cell.split(/\r?\n|\|/).map(line => line.trim()).filter(line => line !== '');
};

const strengthOf = (value: CellValue | undefined, fallback: RequirementStrength): RequirementStrength =>
  (REQUIREMENT_STRENGTHS as readonly string[]).includes(String(value)) ? String(value) as RequirementStrength : fallback;

/** The requirements after the row: the Job's, with the education and experience the row gives. */
function requirementsAfter(row: StagedRow, current: JobRequirements | null): JobRequirements | undefined {
  const educationCode = text(row.values.education_code)?.trim() ?? null;
  const months = whole(row.values.experience_months);
  const touched = educationCode !== null || months !== null
    || (row.values.education_strength ?? null) !== null
    || (row.values.experience_strength ?? null) !== null;
  if (!touched) return undefined;
  const base: JobRequirements = current ?? { education: null, experienceMonths: null, certifications: [], licences: [], languages: [] };
  const education = educationCode ?? base.education?.code ?? null;
  const experience = months ?? base.experienceMonths?.months ?? null;
  return {
    ...base,
    education: education === null ? null : { code: education, strength: strengthOf(row.values.education_strength, base.education?.strength ?? 'required') },
    experienceMonths: experience === null ? null : { months: experience, strength: strengthOf(row.values.experience_strength, base.experienceMonths?.strength ?? 'preferred') },
  };
}

async function educationCodes(ctx: OperationContext, on: LocalDate): Promise<Set<string>> {
  return new Set((await catalogItems(ctx, { kind: jobEducationLevel.key, on })).items.map(item => item.code));
}

export const jobArchitectureSheet: SheetDefinition = {
  code: JOB_ARCHITECTURE_SHEET,
  module: 'org',
  labelKey: 'huvela.org.structure.import.sheets.job_architecture',
  columns: ARCHITECTURE_COLUMNS,
  matchKeys: ['job_code'],
  dependsOn: [JOB_FAMILIES_SHEET, JOB_LEVELS_SHEET],
  async plan(ctx, rows, context) {
    const on = context.cutoverDate;
    const jobs = await listJobs(ctx, { on });
    const families = await listJobFamilies(ctx, { on, includeInactive: true });
    const levels = await listJobLevels(ctx, { on, includeInactive: true });
    const education = await educationCodes(ctx, on);
    const familyCode = (id: Id | null) => families.find(family => family.id === id)?.code ?? null;
    const levelCode = (id: Id | null) => levels.find(level => level.id === id)?.code ?? null;
    const records: ExistingRecord<JobView>[] = jobs.map(job => ({
      ref: job,
      values: {
        job_code: job.code,
        family_code: familyCode(job.familyId),
        level_code: levelCode(job.levelId),
        summary: job.summary,
        responsibilities: job.responsibilities.length > 0 ? job.responsibilities.join('\n') : null,
        education_code: job.requirements?.education?.code ?? null,
        education_strength: job.requirements?.education?.strength ?? null,
        experience_months: job.requirements?.experienceMonths?.months ?? null,
        experience_strength: job.requirements?.experienceMonths?.strength ?? null,
        working_conditions: job.workingConditions,
      },
    }));
    /** A family or level by code: its id, `pending` while an earlier sheet of the run will create it, or `null`. */
    const resolve = (sheet: string, list: readonly { id: Id; code: string }[], value: string): Id | 'pending' | null => {
      const found = list.find(item => item.code === value);
      if (found) return found.id;
      return context.fromRun(sheet, { code: value }) === 'pending' ? 'pending' : null;
    };
    return planRows(rows, async (row): Promise<RowPlan> => {
      const jobCode = code(row.values.job_code)!;
      const responsibilities = responsibilitiesOf(row.values.responsibilities);
      const values: Record<string, CellValue> = {
        ...row.values,
        job_code: jobCode,
        family_code: code(row.values.family_code),
        level_code: code(row.values.level_code),
        responsibilities: responsibilities === null ? null : responsibilities.join('\n'),
      };
      const outcome = classifyRow({ matchKeys: ['job_code'], columns: COMPARED, values, existing: records });
      if (outcome.action === 'create') return issue('job_code', `${ISSUES}.job_unknown`, { code: jobCode });
      const job = outcome.existing.ref;
      const ref: RecordRef = { kind: orgJobKind, id: job.id, version: job.version };
      if (outcome.action === 'unchanged') return { action: 'unchanged', ref };
      const familyValue = code(row.values.family_code);
      const levelValue = code(row.values.level_code);
      const familyId = familyValue === null ? undefined : resolve(JOB_FAMILIES_SHEET, families, familyValue);
      const levelId = levelValue === null ? undefined : resolve(JOB_LEVELS_SHEET, levels, levelValue);
      if (familyId === null) return issue('family_code', `${ERRORS}.job_family_unknown`);
      if (levelId === null) return issue('level_code', `${ERRORS}.job_level_unknown`);
      const educationCode = text(row.values.education_code)?.trim() ?? null;
      if (educationCode !== null && !education.has(educationCode)) return issue('education_code', `${ERRORS}.education_level_unknown`);
      const reason = text(row.values.reason)?.trim() || null;
      if (levelValue !== null && levelValue !== levelCode(job.levelId) && reason === null) {
        const holders = (await usageOf(ctx, 'job', [job.id], on)).reduce((sum, finding) => sum + finding.count, 0);
        if (holders > 0) return issue('reason', `${ERRORS}.job_level_change_needs_reason`, { count: holders });
      }
      const summary = text(row.values.summary);
      const workingConditions = text(row.values.working_conditions);
      const requirements = requirementsAfter(row, job.requirements);
      return {
        action: 'update',
        ref,
        changes: outcome.changes,
        step: commandStep(saveJob, {
          id: job.id,
          code: job.code,
          title: job.title,
          description: job.description,
          usableAsFunction: job.usableAsFunction,
          packData: job.packData,
          legalEntityId: job.legalEntityId,
          // While validating, a family or level the run creates has no id yet; the commit plans again once it exists.
          ...(familyId !== undefined && familyId !== 'pending' ? { familyId } : {}),
          ...(levelId !== undefined && levelId !== 'pending' ? { levelId } : {}),
          ...(summary !== null ? { summary } : {}),
          ...(responsibilities !== null ? { responsibilities } : {}),
          ...(requirements !== undefined ? { requirements } : {}),
          ...(workingConditions !== null ? { workingConditions } : {}),
          validFrom: on,
          ...(reason ? { reason } : {}),
          origin: context.origin,
        }, { options: { expectedVersion: job.version } }),
      };
    });
  },
};

/** The sheets of job architecture, in dependency order, for the group's composition part. */
export const JOB_ARCHITECTURE_SHEETS: readonly SheetDefinition[] = [jobFamiliesSheet, jobLevelsSheet, jobArchitectureSheet];
