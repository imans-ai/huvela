/**
 * The wire types of the `templates` routes (`/api/huvela/ui/performance/templates`,
 * `rating-scales`), mirrored from the server so the client imports nothing of it (ADR 0010).
 */
import type { FormView, LocalizedText, RatingLabel, Relation } from '../reviews/types';

export const TEMPLATE_STATES = ['draft', 'published', 'retired'] as const;
export type TemplateState = (typeof TEMPLATE_STATES)[number];

export type Instrument = 'questions' | 'competencies' | 'overall' | 'potential';

/** A section of a template's definition, as far as the screens read it. */
export interface SectionDefinition {
  readonly id: string;
  readonly instrument: Instrument;
  readonly title: LocalizedText;
  readonly description?: LocalizedText;
  readonly weight?: number;
  readonly answeredBy?: Readonly<Partial<Record<Relation, number>>>;
  readonly computable?: boolean;
  readonly allowNotApplicable?: boolean;
  readonly scale?: { readonly points: readonly { readonly label: LocalizedText; readonly anchor?: LocalizedText }[] };
  readonly items?: readonly { readonly id: string; readonly kind?: 'rating' | 'comment'; readonly text: LocalizedText }[];
}

export interface TemplateDefinition {
  readonly relations: readonly Relation[];
  readonly sections: readonly SectionDefinition[];
  readonly releaseMode: 'manager_within_window' | 'all_at_once';
  readonly conclusionApproval: boolean;
  readonly ratingScaleId: string | null;
  readonly calibration?: 'required' | 'optional';
  readonly potentialScaleId?: string;
  readonly matrixId?: string;
}

export interface RatingScaleView {
  readonly id: string;
  readonly family: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly labels: readonly RatingLabel[];
  readonly comparableWithPrevious: boolean;
  readonly latest: boolean;
  readonly publishedAt: string;
}

export interface TemplateVersionView {
  readonly id: string;
  readonly templateId: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText | null;
  readonly definition: TemplateDefinition;
  readonly developmentOnly: boolean;
  readonly ratingScale: RatingScaleView | null;
  readonly publishedAt: string;
}

/** `GET templates/[templateId]`. */
export interface TemplateView {
  readonly id: string;
  readonly code: string;
  readonly state: TemplateState;
  readonly version: number;
  readonly draft: { readonly name: LocalizedText; readonly description: LocalizedText | null; readonly definition: TemplateDefinition };
  readonly problems: readonly { readonly path: readonly (string | number)[]; readonly message: string }[];
  readonly unpublishedChanges: boolean;
  readonly current: TemplateVersionView | null;
  readonly versions: readonly { readonly id: string; readonly number: number; readonly publishedAt: string }[];
}

/** `GET templates`. */
export interface TemplateRowView {
  readonly id: string;
  readonly code: string;
  readonly state: TemplateState;
  readonly name: LocalizedText;
  readonly version: number;
  readonly currentVersion: { readonly id: string; readonly number: number; readonly developmentOnly: boolean } | null;
  readonly unpublishedChanges: boolean;
}

/** `GET templates/[templateId]/preview`: the form one Relation would answer. */
export type FormPreview = FormView;

export const PROGRAMME_STATES = ['draft', 'active', 'paused', 'retired'] as const;
export type ProgrammeState = (typeof PROGRAMME_STATES)[number];

export const STAGE_OFFSETS = ['opens', 'answeringDue', 'answeringCutoff', 'conclusionDue', 'releaseFrom', 'releaseUntil'] as const;
export type StageOffset = (typeof STAGE_OFFSETS)[number];

/** Days from the anchor date to each stage date; negative before it. */
export type StageOffsets = Readonly<Record<StageOffset, number>>;

/** A relationship predicate of a programme's rule, as far as the screens build one. */
export type ProgrammePredicate
  = | { readonly kind: 'legal_entity'; readonly values: readonly string[] }
    | { readonly kind: 'unit'; readonly values: readonly string[]; readonly descendants: boolean }
    | { readonly kind: string; readonly values?: readonly string[] };

export interface ProgrammeRule {
  readonly predicates: readonly ProgrammePredicate[];
  readonly minDaysSinceAdmission: number | null;
  readonly include: readonly string[];
  readonly exclude: readonly string[];
}

/** `GET programmes`, `GET programmes/[programmeId]`. */
export interface ProgrammeView {
  readonly id: string;
  readonly name: string;
  readonly state: ProgrammeState;
  readonly version: number;
  readonly template: {
    readonly id: string;
    readonly code: string;
    readonly name: LocalizedText;
    readonly current: { readonly id: string; readonly number: number; readonly relations: readonly Relation[] } | null;
  };
  readonly anchor: { readonly kind: string; readonly parameters: Readonly<Record<string, unknown>>; readonly labelKey: string | null };
  readonly offsets: StageOffsets;
  readonly rule: ProgrammeRule;
  readonly preset: { readonly code: string; readonly labelKey: string | null } | null;
  readonly reviews: { readonly pending: number; readonly running: number; readonly ended: number };
  readonly updatedAt: string;
}

/** A preset a Country Pack offers. */
export interface ProgrammePresetView {
  readonly code: string;
  readonly labelKey: string;
  readonly descriptionKey: string;
  readonly anchor: { readonly kind: string; readonly parameters: Readonly<Record<string, unknown>> };
  readonly offsets: StageOffsets;
  readonly managerOnly: boolean;
  readonly legalEntityIds: readonly string[];
}

/** `GET programmes/options`. */
export interface ProgrammeOptions {
  readonly anchors: readonly { readonly code: string; readonly labelKey: string; readonly followsMoves: boolean }[];
  readonly presets: readonly ProgrammePresetView[];
  readonly templates: readonly { readonly id: string; readonly code: string; readonly name: LocalizedText; readonly published: boolean; readonly relations: readonly Relation[] }[];
}

/** The body of `POST programmes` and `PATCH programmes/[programmeId]`. */
export interface ProgrammeBody {
  readonly name: string;
  readonly templateId: string;
  readonly anchor?: { readonly kind: string; readonly parameters: Readonly<Record<string, number>> } | null;
  readonly offsets?: StageOffsets | null;
  readonly rule: ProgrammeRule;
  readonly preset?: string | null;
}
