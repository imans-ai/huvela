/**
 * The team matrix and the comparison with another Job (ADR 0120). Both are views of `standing`, so
 * assessed levels reach the viewer only as the access module allows.
 *
 * - `teamMatrix`: the actor's own current reports (one level down, on the date; of one of the
 *   actor's relationships when named, else of each) × the competencies of
 *   kind `knowledge` or `skill` any of them is expected to hold, has been assessed on or has an
 *   Observation of, optionally of one group; Certifications as extra columns when `learning`
 *   answers (`registerCertificationReader`). Each cell: the expected level, the latest assessment
 *   with its source and date, the state, the Observations. Columns carry coverage counts; rows are
 *   alphabetical, carry no total and offer no other order.
 * - `compare`: the standing of a relationship against the profile of another Job on a date, per
 *   competency `met | not_met | not_assessed`. Career and succession call it; they never assemble
 *   it.
 */
import { accessContext } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { type AssessedLevel, type StandingView, standing } from '../assessments';
import { competenciesToday } from '../kinds';
import { currentVersions } from '../library';
import { resolveForJob } from '../profiles';
import { scaleComparator } from '../scales';
import type { CompetencyKind, LocalizedText } from '../schema';
import { type CellFacts, type CellState, type ColumnCoverage, type ComparisonState, cellState, columnCoverage, comparisonState } from './domain/matrix';
import { DIRECT_KINDS } from './kinds';
import { type ObservationView, readObservations } from './observations';
import { type CertificationState, registeredCertificationReader } from './ports';

export interface MatrixColumn {
  readonly competencyId: Id;
  /** The current version, the one a direct assessment is recorded on. */
  readonly versionId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly kind: CompetencyKind;
  readonly groupCode: string;
  /** The levels of the competency's scale, with this competency's anchors where it has its own. */
  readonly levels: readonly { readonly level: number; readonly name: LocalizedText; readonly anchor: LocalizedText }[];
  readonly coverage: ColumnCoverage;
}

export interface MatrixCell {
  readonly competencyId: Id;
  readonly expectedLevel: number | null;
  readonly expectedLevelName: LocalizedText | null;
  readonly assessed: AssessedLevel | null;
  readonly state: CellState;
  /** The report's Observations of this competency, newest first. */
  readonly observations: readonly ObservationView[];
}

export interface MatrixCertification {
  readonly code: string;
  readonly state: CertificationState;
  readonly validUntil: LocalDate | null;
}

export interface MatrixRow {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string;
  /** One per column, in the columns' order. */
  readonly cells: readonly MatrixCell[];
  /** One per Certification column, in its order; empty when `learning` does not answer. */
  readonly certifications: readonly MatrixCertification[];
}

export interface TeamMatrixView {
  /** The actor's own relationships whose reports are the rows. */
  readonly managerRelationshipIds: readonly Id[];
  readonly on: LocalDate;
  readonly columns: readonly MatrixColumn[];
  /** `null` while no module answers for Certifications. */
  readonly certificationColumns: readonly { readonly code: string; readonly label: string; readonly held: number }[] | null;
  /** Alphabetical; never ordered by a level. */
  readonly rows: readonly MatrixRow[];
  /** Some assessed levels exist that the viewer may not read. */
  readonly assessedHidden: boolean;
}

export interface ComparisonEntry {
  readonly competencyId: Id;
  readonly code: string;
  readonly name: LocalizedText;
  readonly expectedLevel: number;
  readonly expectedLevelName: LocalizedText | null;
  readonly levelCount: number;
  readonly assessed: AssessedLevel | null;
  readonly state: ComparisonState;
  /** An assessment exists, on a scale that cannot be compared with the target's. */
  readonly incomparable: boolean;
}

export interface JobComparisonView {
  readonly relationshipId: Id;
  readonly targetJobId: Id;
  readonly on: LocalDate;
  readonly entries: readonly ComparisonEntry[];
  readonly assessedHidden: boolean;
}

const notOwnTeam = () => new HuvelaError('no_access', {
  i18nKey: 'huvela.competencies.errors.not_own_team',
  message: 'competencies: the team matrix is the manager\'s own',
  details: { rule: 'competencies.not_own_team' },
});

/** The standing of a relationship against the profile `targetJobId` expects on a date. */
export const compare = defineQuery('competencies.compare', async (ctx, input: { relationshipId: Id; targetJobId: Id; date?: LocalDate | null; leads?: boolean }): Promise<JobComparisonView> => {
  const on = input.date ? LocalDate.parse(input.date) : competenciesToday(ctx);
  const current = await standing(ctx, { relationshipId: input.relationshipId, date: on });
  const target = await resolveForJob(ctx, { jobId: input.targetJobId, on, leads: input.leads ?? false });
  const comparable = await scaleComparator(ctx);
  const assessedOf = new Map(current.entries.map(entry => [entry.competencyId, entry.assessed]));
  const entries = target.entries.map((entry): ComparisonEntry => {
    const assessed = assessedOf.get(entry.competencyId) ?? null;
    const fits = assessed !== null && comparable(assessed.scaleVersionId, entry.scaleVersionId);
    return {
      competencyId: entry.competencyId,
      code: entry.code,
      name: entry.name,
      expectedLevel: entry.expectedLevel,
      expectedLevelName: entry.levelName,
      levelCount: entry.levelCount,
      assessed,
      state: comparisonState({ expectedLevel: entry.expectedLevel, assessedLevel: assessed?.level ?? null, comparable: fits }),
      incomparable: assessed !== null && !fits,
    };
  });
  return { relationshipId: input.relationshipId, targetJobId: input.targetJobId, on, entries, assessedHidden: current.assessedHidden };
});

/** The manager's matrix of current reports, as the module's comment says. */
export const teamMatrix = defineQuery('competencies.teamMatrix', async (ctx, input: { managerRelationshipId?: Id | null; date?: LocalDate | null; group?: string | null }): Promise<TeamMatrixView> => {
  const on = input.date ? LocalDate.parse(input.date) : competenciesToday(ctx);
  const access = await accessContext(ctx);
  if (input.managerRelationshipId && !access.relationshipIds.includes(input.managerRelationshipId)) throw notOwnTeam();
  const managerRelationshipIds = input.managerRelationshipId ? [input.managerRelationshipId] : [...access.relationshipIds];
  const reportIds = new Set<Id>();
  for (const managerRelationshipId of managerRelationshipIds) {
    for (const id of await people(ctx).reports(ctx, { managerRelationshipId, on, depth: 1 })) reportIds.add(id);
  }
  const reports: { relationshipId: Id; personId: Id; standing: StandingView }[] = [];
  for (const relationshipId of reportIds) {
    const employment = await people(ctx).employment(ctx, { relationshipId });
    if (!employment) continue;
    reports.push({ relationshipId, personId: employment.personId, standing: await standing(ctx, { relationshipId, date: on }) });
  }
  const observed = await readObservations(ctx, reports.map(report => report.personId));
  const competencyIds = new Set<Id>([
    ...reports.flatMap(report => report.standing.entries.map(entry => entry.competencyId)),
    ...observed.rows.map(row => row.competencyId),
  ]);
  const current = await currentVersions(ctx, [...competencyIds]);
  const columns = [...current.values()]
    .filter(({ competency, version }) => competency.state === 'active' && version.kind !== null && DIRECT_KINDS.includes(version.kind))
    .filter(({ version }) => !input.group || version.groupCode === input.group)
    .sort((a, b) => a.version.groupCode.localeCompare(b.version.groupCode) || a.competency.code.localeCompare(b.competency.code));

  const names = await people(ctx).displayNames(ctx, { personIds: reports.map(report => report.personId), purpose: 'everyday' });
  const rows = reports.map((report) => {
    const byCompetency = new Map(report.standing.entries.map(entry => [entry.competencyId, entry]));
    const facts: CellFacts[] = columns.map(({ competency }) => {
      const entry = byCompetency.get(competency.id);
      return {
        expectedLevel: entry?.expected?.level ?? null,
        assessedLevel: entry?.assessed?.level ?? null,
        gap: entry?.gap ?? null,
        incomparable: entry?.incomparable ?? false,
        hidden: report.standing.assessedHidden,
      };
    });
    const cells = columns.map(({ competency }, index): MatrixCell => {
      const entry = byCompetency.get(competency.id);
      const fact = facts[index]!;
      return {
        competencyId: competency.id,
        expectedLevel: fact.expectedLevel,
        expectedLevelName: entry?.expected?.levelName ?? null,
        assessed: entry?.assessed ?? null,
        state: cellState(fact),
        observations: observed.rows.filter(row => row.personId === report.personId && row.competencyId === competency.id),
      };
    });
    return { report, name: names.get(report.personId) ?? '', cells, facts };
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const reader = registeredCertificationReader();
  const held = reader ? await reader.heldBy(ctx, { relationshipIds: reports.map(report => report.relationshipId), date: on }) : null;
  const certificationColumns = held === null
    ? null
    : [...new Map(held.map(item => [item.code, item.label])).entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([code, label]) => ({ code, label, held: held.filter(item => item.code === code && (item.state === 'held' || item.state === 'expiring')).length }));

  return {
    managerRelationshipIds,
    on,
    columns: columns.map(({ competency, version }, index): MatrixColumn => ({
      competencyId: competency.id,
      versionId: version.id,
      code: competency.code,
      name: version.name,
      kind: version.kind!,
      groupCode: version.groupCode,
      levels: version.levels.map(level => ({ level: level.level, name: level.name, anchor: level.anchor })),
      coverage: columnCoverage(rows.flatMap((row) => {
        const cell = row.cells[index];
        const fact = row.facts[index];
        return cell && fact ? [{ ...fact, state: cell.state }] : [];
      }), version.levels.length),
    })),
    certificationColumns,
    rows: rows.map(({ report, name, cells }): MatrixRow => ({
      relationshipId: report.relationshipId,
      personId: report.personId,
      name,
      cells,
      certifications: (certificationColumns ?? []).map(({ code }) => {
        const found = held?.find(item => item.relationshipId === report.relationshipId && item.code === code);
        return { code, state: found?.state ?? 'unknown', validUntil: found?.validUntil ?? null };
      }),
    })),
    assessedHidden: reports.some(report => report.standing.assessedHidden),
  };
});
