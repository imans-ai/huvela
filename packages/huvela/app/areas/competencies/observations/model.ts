/**
 * The response shapes of operation group `observations`'s routes, as the screens read them
 * (mirroring the server views; client code never imports `server/`), and the pure helpers of the
 * matrix and the forms. No Vue or Nuxt runtime import: tested under `test/client/`.
 */
import { z } from 'zod';
import type { AssessedLevel, LocalizedText, Standing } from '../model';

export const OBSERVATION_SOURCES = ['self_declared', 'learning_completed', 'experience', 'selection'] as const;
export type ObservationSource = (typeof OBSERVATION_SOURCES)[number];

export interface Observation {
  readonly id: string;
  readonly personId: string;
  readonly competencyId: string;
  readonly competencyVersionId: string;
  readonly code: string;
  readonly name: LocalizedText;
  readonly kind: string | null;
  readonly source: ObservationSource;
  readonly ref: { readonly kind: string; readonly id: string } | null;
  readonly note: string | null;
  readonly observedOn: string;
  readonly recordedAt: string;
}

export interface ReferenceLabel {
  readonly competencyId: string;
  readonly code: string;
  readonly name: LocalizedText;
  readonly since: string;
  readonly confirmedOn: string;
  readonly stale: boolean;
}

/** `GET /api/huvela/ui/competencies/observations`. */
export interface PersonObservations {
  readonly personId: string;
  readonly observations: readonly Observation[];
  readonly references: readonly ReferenceLabel[];
  readonly hidden: boolean;
}

/** `GET /api/huvela/ui/competencies/mine`. */
export interface MyCompetencies {
  readonly personId: string;
  readonly on: string;
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityName: string; readonly standing: Standing }[];
  readonly observations: PersonObservations;
}

export type CellState
  = | 'met'
    | 'below'
    | 'not_assessed'
    | 'not_expected'
    | 'incomparable'
    | 'hidden';

export const CELL_STATES: readonly CellState[] = ['met', 'below', 'not_assessed', 'not_expected', 'incomparable', 'hidden'];

export interface MatrixColumn {
  readonly competencyId: string;
  readonly versionId: string;
  readonly code: string;
  readonly name: LocalizedText;
  readonly kind: string;
  readonly groupCode: string;
  readonly levels: readonly { readonly level: number; readonly name: LocalizedText; readonly anchor: LocalizedText }[];
  readonly coverage: {
    readonly assessed: number;
    readonly expected: number;
    readonly met: number;
    readonly atOrAbove: readonly number[];
    readonly threshold: number | null;
  };
}

export interface MatrixCell {
  readonly competencyId: string;
  readonly expectedLevel: number | null;
  readonly expectedLevelName: LocalizedText | null;
  readonly assessed: AssessedLevel | null;
  readonly state: CellState;
  readonly observations: readonly Observation[];
}

export interface MatrixRow {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string;
  readonly cells: readonly MatrixCell[];
  readonly certifications: readonly { readonly code: string; readonly state: string; readonly validUntil: string | null }[];
}

/** `GET /api/huvela/ui/competencies/team-matrix`. */
export interface TeamMatrix {
  readonly managerRelationshipIds: readonly string[];
  readonly on: string;
  readonly columns: readonly MatrixColumn[];
  readonly certificationColumns: readonly { readonly code: string; readonly label: string; readonly held: number }[] | null;
  readonly rows: readonly MatrixRow[];
  readonly assessedHidden: boolean;
}

export type ComparisonState
  = | 'met'
    | 'not_met'
    | 'not_assessed';

/** `GET /api/huvela/ui/competencies/compare`. */
export interface JobComparison {
  readonly relationshipId: string;
  readonly targetJobId: string;
  readonly on: string;
  readonly entries: readonly {
    readonly competencyId: string;
    readonly code: string;
    readonly name: LocalizedText;
    readonly expectedLevel: number;
    readonly expectedLevelName: LocalizedText | null;
    readonly levelCount: number;
    readonly assessed: AssessedLevel | null;
    readonly state: ComparisonState;
    readonly incomparable: boolean;
  }[];
  readonly assessedHidden: boolean;
}

/** The cells of the matrix that need attention, for the phone list: below the expected level, or expected and not assessed. */
export function gapsOf(row: MatrixRow, columns: readonly MatrixColumn[]): { column: MatrixColumn; cell: MatrixCell }[] {
  return row.cells.flatMap((cell, index) => {
    const column = columns[index];
    if (!column) return [];
    const gap = cell.state === 'below' || (cell.state === 'not_assessed' && cell.expectedLevel !== null);
    return gap ? [{ column, cell }] : [];
  });
}

/** How many reports are at the column's threshold level or above, for its header; `null` when no level is expected. */
export function coverageAtThreshold(column: MatrixColumn): { level: number; count: number } | null {
  const level = column.coverage.threshold;
  if (level === null) return null;
  return { level, count: column.coverage.atOrAbove[level - 1] ?? 0 };
}

/** The icon of an assessment's or Observation's source, so a cell shows where its level came from. */
export function sourceIcon(source: string): string {
  if (source === 'direct') return 'i-lucide-user-check';
  if (source === 'review_result') return 'i-lucide-clipboard-check';
  if (source === 'self_declared') return 'i-lucide-hand';
  if (source === 'learning_completed') return 'i-lucide-graduation-cap';
  if (source === 'selection') return 'i-lucide-user-plus';
  return 'i-lucide-briefcase';
}

// ---------------------------------------------------------------------------------------------
// Forms

const note = z.string().trim().max(2000);

export interface DirectAssessmentFormState {
  level: number | null;
  note: string;
}

export const directAssessmentSchema = z.object({
  level: z.number().int().min(1).max(7).nullable(),
  note: note.min(1),
});

export interface DeclareFormState {
  competencyId: string;
  note: string;
}

export const declareSchema = z.object({
  competencyId: z.string().min(1),
  note,
});

export interface ResponseFormState {
  response: string;
}

export const responseSchema = z.object({ response: note.min(1) });
