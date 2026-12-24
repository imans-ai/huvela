/**
 * The pure part of the competencies screens: what the routes under `/api/huvela/ui/competencies`
 * answer (client code never imports server types, ADR 0010), the text of a field in the reader's
 * locale, the form states with their route inputs and client schemas of the same shape, and the
 * placement of a refusal on the form. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Responses

/** A text per locale (`pt-br`, `en`...); free text is never translated. */
export type LocalizedText = Readonly<Record<string, string>>;

export type CompetencyKind = 'knowledge' | 'skill' | 'attitude';
export const COMPETENCY_KINDS: readonly CompetencyKind[] = ['knowledge', 'skill', 'attitude'];

export type ScopeKind = 'organization' | 'leadership' | 'job_family' | 'job_level' | 'family_level' | 'job';

export interface EffectiveLevel {
  readonly level: number;
  readonly name: LocalizedText;
  readonly anchor: LocalizedText;
  readonly ownAnchor: boolean;
}

export interface Behaviour {
  readonly id: string;
  readonly text: LocalizedText;
}

/** The Company Value a competency of group `values` cites, as it was shown when it was cited. */
export interface CitedCompanyValue {
  readonly code: string;
  readonly labels: LocalizedText;
  readonly labelKey: string | null;
}

export interface CompetencyVersion {
  readonly id: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly kind: CompetencyKind | null;
  readonly groupCode: string;
  readonly scaleVersionId: string;
  readonly behaviours: readonly Behaviour[];
  readonly anchors: Readonly<Record<string, LocalizedText>>;
  readonly levels: readonly EffectiveLevel[];
  readonly companyValue: CitedCompanyValue | null;
  readonly publishedAt: string;
}

export interface CompetencyRow {
  readonly id: string;
  readonly code: string;
  readonly state: 'active' | 'retired';
  readonly version: number;
  readonly current: CompetencyVersion;
  readonly scaleFamily: string | null;
  readonly scaleName: LocalizedText | null;
  readonly scaleNumber: number | null;
}

export interface CompetencyGroup {
  readonly code: string;
  readonly labelKey: string | null;
  readonly labels: Readonly<Record<string, string>>;
}

/** `GET /api/huvela/ui/competencies`. */
export interface Library {
  readonly competencies: readonly CompetencyRow[];
  readonly groups: readonly CompetencyGroup[];
}

export interface ScaleLevel {
  readonly level: number;
  readonly name: LocalizedText;
  readonly anchor: LocalizedText;
}

export interface ScaleVersion {
  readonly id: string;
  readonly family: string;
  readonly number: number;
  readonly name: LocalizedText;
  readonly levels: readonly ScaleLevel[];
  readonly comparableWithPrevious: boolean;
  readonly comparableWith: readonly string[];
  readonly latest: boolean;
  readonly publishedAt: string;
}

/** `GET /api/huvela/ui/competencies/scales` (one family). */
export interface ScaleFamily {
  readonly family: string;
  readonly versions: readonly ScaleVersion[];
}

/** `GET /api/huvela/ui/competencies/[id]`. */
export interface CompetencyDetail extends CompetencyRow {
  readonly shown: CompetencyVersion;
  readonly scale: ScaleVersion;
  readonly versions: readonly { readonly id: string; readonly number: number; readonly name: LocalizedText; readonly publishedAt: string }[];
  readonly groups: readonly CompetencyGroup[];
}

export interface Scope {
  readonly kind: ScopeKind;
  readonly refId: string | null;
  readonly secondRefId: string | null;
  readonly label: string | null;
}

export interface Expectation {
  readonly competencyId: string;
  readonly code: string;
  readonly name: LocalizedText;
  readonly versionId: string;
  readonly scaleVersionId: string;
  readonly expectedLevel: number;
  readonly levelName: LocalizedText | null;
  readonly levelCount: number;
}

/** `GET /api/huvela/ui/competencies/profiles` (one profile). */
export interface Profile {
  readonly id: string;
  readonly scope: Scope;
  readonly version: number;
  readonly on: string;
  readonly rows: readonly Expectation[];
  readonly from: string | null;
  readonly to: string | null;
  readonly nextChangeOn: string | null;
  readonly history: readonly { readonly from: string; readonly to: string | null; readonly kind: 'change' | 'correction'; readonly reason: string | null; readonly count: number }[];
}

export interface ResolvedEntry extends Expectation {
  readonly source: { readonly profileId: string; readonly scope: Scope; readonly validFrom: string };
  readonly overridden: readonly { readonly profileId: string; readonly scope: Scope; readonly expectedLevel: number }[];
}

/** `GET /api/huvela/ui/competencies/job-profile`. */
export interface ResolvedProfile {
  readonly on: string;
  readonly entries: readonly ResolvedEntry[];
}

export interface AssessedLevel {
  readonly id: string;
  readonly level: number;
  readonly levelName: LocalizedText | null;
  readonly assessedOn: string;
  readonly scaleVersionId: string;
  readonly competencyVersionId: string;
  /** `review_result` or `direct`. */
  readonly source: { readonly kind: string; readonly id: string; readonly version: number };
  /** A direct assessment's note, author and the person's response; `null` for a review result. */
  readonly note: string | null;
  readonly author: string | null;
  readonly response: string | null;
  readonly respondedAt: string | null;
}

export interface StandingEntry {
  readonly competencyId: string;
  readonly code: string;
  readonly name: LocalizedText;
  readonly levelCount: number;
  readonly expected: { readonly level: number; readonly levelName: LocalizedText | null; readonly source: ResolvedEntry['source'] } | null;
  readonly assessed: AssessedLevel | null;
  readonly gap: number | null;
  readonly incomparable: boolean;
}

export interface Standing {
  readonly relationshipId: string;
  readonly on: string;
  readonly entries: readonly StandingEntry[];
  readonly assessedHidden: boolean;
}

/** `GET /api/huvela/ui/competencies/standing`. */
export interface PersonStanding {
  readonly personId: string;
  readonly on: string;
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityName: string; readonly standing: Standing }[];
}

/** `GET /api/huvela/ui/competencies/standing-history` (one entry). */
export interface StandingHistoryEntry extends AssessedLevel {
  readonly id: string;
  readonly comparableWithLatest: boolean;
}

// ---------------------------------------------------------------------------------------------
// Text

const languageOf = (locale: string) => locale.toLowerCase().split('-')[0]!;

/** The text in the reader's locale, else the same language, else Brazilian Portuguese, else any. */
export function localized(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  const entries = Object.entries(text).filter(([, value]) => value.trim() !== '');
  if (entries.length === 0) return '';
  const wanted = locale.toLowerCase();
  const exact = entries.find(([key]) => key.toLowerCase() === wanted);
  if (exact) return exact[1];
  const language = entries.find(([key]) => languageOf(key) === languageOf(wanted));
  if (language) return language[1];
  const fallback = entries.find(([key]) => key === 'pt-br') ?? entries[0]!;
  return fallback[1];
}

/** Sets the reader's locale's text, keeping the others. */
export function withLocale(text: LocalizedText | null | undefined, locale: string, value: string): Record<string, string> {
  return { ...(text ?? {}), [locale.toLowerCase()]: value };
}

/** The label of a group: the Organization's own label, else the system label. */
export function groupLabel(group: CompetencyGroup | undefined, locale: string, t: (key: string) => string): string {
  if (!group) return '';
  const own = localized(group.labels, locale);
  if (own) return own;
  return group.labelKey ? t(group.labelKey) : group.code;
}

/** The group whose competencies cite a Company Value. */
export const VALUES_GROUP = 'values';

/** The select value for "no Company Value" (a select item cannot have an empty value). */
export const NO_VALUE = 'none';

/** A published competency of group `values` that cites no Company Value: the library and the form warn. */
export const lacksCompanyValue = (row: Pick<CompetencyRow, 'state' | 'current'>) =>
  row.state === 'active' && row.current.groupCode === VALUES_GROUP && row.current.companyValue === null;

/** The label of a cited Company Value: the label stored when it was cited. */
export function companyValueLabel(value: CitedCompanyValue, locale: string, t: (key: string) => string): string {
  return localized(value.labels, locale) || (value.labelKey ? t(value.labelKey) : value.code);
}

/** Lowercase without accents, for searching. */
export const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// ---------------------------------------------------------------------------------------------
// Failures

/** The form fields a refusal names; the strip shows it when it names none of them. */
export function placeFailure(fields: readonly string[], formFields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.map(field => field.split('.')[0]!).filter(field => formFields.includes(field));
  return { fields: [...new Set(known)], strip: known.length === 0 };
}

// ---------------------------------------------------------------------------------------------
// Competency form

export interface CompetencyFormState {
  code: string;
  name: string;
  description: string;
  kind: string;
  groupCode: string;
  scaleVersionId: string;
  behaviours: { id: string | null; text: string }[];
  anchors: Record<string, string>;
  /** A Company Value code, or `NO_VALUE`; sent only for group `values`. */
  companyValue: string;
}

export const competencySchema = z.object({
  code: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(4000),
  kind: z.string(),
  groupCode: z.string().min(1),
  scaleVersionId: z.string().min(1),
  behaviours: z.array(z.object({ id: z.string().nullable(), text: z.string().trim().min(1).max(1000) })).max(30),
  anchors: z.record(z.string(), z.string().max(1000)),
  companyValue: z.string(),
});

export function competencyFormState(detail: CompetencyRow | null, locale: string, defaults: { groupCode: string; scaleVersionId: string }): CompetencyFormState {
  const version = detail?.current;
  return {
    code: detail?.code ?? '',
    name: localized(version?.name, locale),
    description: localized(version?.description, locale),
    kind: version?.kind ?? 'none',
    groupCode: version?.groupCode ?? defaults.groupCode,
    scaleVersionId: version?.scaleVersionId ?? defaults.scaleVersionId,
    behaviours: (version?.behaviours ?? []).map(behaviour => ({ id: behaviour.id, text: localized(behaviour.text, locale) })),
    anchors: Object.fromEntries(Object.entries(version?.anchors ?? {}).map(([level, text]) => [level, localized(text, locale)])),
    companyValue: version?.companyValue?.code ?? NO_VALUE,
  };
}

const isKind = (value: string): value is CompetencyKind => (COMPETENCY_KINDS as readonly string[]).includes(value);

/** The route input: the reader's locale's texts replace that locale's, the others are kept. */
export function competencyInput(state: CompetencyFormState, previous: CompetencyRow | null, locale: string) {
  const version = previous?.current;
  const behaviourText = (id: string | null) => version?.behaviours.find(behaviour => behaviour.id === id)?.text;
  const anchors: Record<string, Record<string, string>> = {};
  for (const [level, value] of Object.entries(state.anchors)) {
    const text = withLocale(version?.anchors[level], locale, value.trim());
    if (Object.values(text).some(entry => entry.trim() !== '')) anchors[level] = text;
  }
  return {
    code: state.code.trim(),
    name: withLocale(version?.name, locale, state.name.trim()),
    description: withLocale(version?.description, locale, state.description.trim()),
    kind: isKind(state.kind) ? state.kind : null,
    groupCode: state.groupCode,
    scaleVersionId: state.scaleVersionId,
    behaviours: state.behaviours.map(behaviour => ({ id: behaviour.id, text: withLocale(behaviourText(behaviour.id), locale, behaviour.text.trim()) })),
    anchors,
    companyValue: state.groupCode === VALUES_GROUP && state.companyValue !== NO_VALUE ? state.companyValue : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Scale form

export interface ScaleFormState {
  family: string;
  name: string;
  levels: { name: string; anchor: string }[];
  comparableWithPrevious: boolean;
}

export const scaleSchema = z.object({
  family: z.string().trim().min(1).max(48).regex(/^[A-Za-z0-9][A-Za-z0-9-]*$/),
  name: z.string().trim().min(1).max(200),
  levels: z.array(z.object({ name: z.string().trim().min(1).max(100), anchor: z.string().trim().min(1).max(1000) })).min(2).max(7),
  comparableWithPrevious: z.boolean(),
});

/** A new family (five empty levels) or the next version of one, starting from its latest version. */
export function scaleFormState(latest: ScaleVersion | null, locale: string): ScaleFormState {
  if (!latest) return { family: '', name: '', levels: Array.from({ length: 5 }, () => ({ name: '', anchor: '' })), comparableWithPrevious: false };
  return {
    family: latest.family,
    name: localized(latest.name, locale),
    levels: latest.levels.map(level => ({ name: localized(level.name, locale), anchor: localized(level.anchor, locale) })),
    comparableWithPrevious: true,
  };
}

export function scaleInput(state: ScaleFormState, latest: ScaleVersion | null, locale: string) {
  return {
    family: state.family.trim().toLowerCase(),
    name: withLocale(latest?.name, locale, state.name.trim()),
    levels: state.levels.map((level, index) => ({
      name: withLocale(latest?.levels[index]?.name, locale, level.name.trim()),
      anchor: withLocale(latest?.levels[index]?.anchor, locale, level.anchor.trim()),
    })),
    comparableWithPrevious: latest ? state.comparableWithPrevious : false,
  };
}

// ---------------------------------------------------------------------------------------------
// Profile form

export interface ProfileFormState {
  scopeKind: ScopeKind;
  /** The Job, Job Family or Job Level; the family of a family and level scope. */
  refId: string;
  /** The Job Level of a family and level scope. */
  secondRefId: string;
  rows: { competencyId: string; expectedLevel: number }[];
  validFrom: string;
  kind: string;
  reason: string;
}

const SCOPE_KINDS: readonly ScopeKind[] = ['organization', 'leadership', 'job_family', 'job_level', 'family_level', 'job'];

/** Whether a scope kind names a Job, Job Family or Job Level. */
export const scopeNeedsRef = (kind: string) => kind !== 'organization' && kind !== 'leadership';

export const profileSchema = z.object({
  scopeKind: z.enum(SCOPE_KINDS),
  refId: z.string(),
  secondRefId: z.string(),
  rows: z.array(z.object({ competencyId: z.string().min(1), expectedLevel: z.number().int().min(1).max(7) })).max(100),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.string(),
  reason: z.string().max(500),
}).refine(state => state.kind === 'change' || state.reason.trim() !== '', { path: ['reason'], message: 'required' })
  .refine(state => !scopeNeedsRef(state.scopeKind) || state.refId !== '', { path: ['refId'], message: 'required' })
  .refine(state => state.scopeKind !== 'family_level' || state.secondRefId !== '', { path: ['secondRefId'], message: 'required' });

export function profileFormState(profile: Profile | null, on: string): ProfileFormState {
  return {
    scopeKind: profile?.scope.kind ?? 'organization',
    refId: profile?.scope.refId ?? '',
    secondRefId: profile?.scope.secondRefId ?? '',
    rows: (profile?.rows ?? []).map(row => ({ competencyId: row.competencyId, expectedLevel: row.expectedLevel })),
    validFrom: on,
    kind: 'change',
    reason: '',
  };
}

export function profileInput(state: ProfileFormState) {
  const scopeKind = state.scopeKind;
  return {
    scope: {
      kind: scopeKind,
      refId: scopeNeedsRef(scopeKind) ? state.refId || null : null,
      secondRefId: scopeKind === 'family_level' ? state.secondRefId || null : null,
    },
    rows: state.rows.filter(row => row.competencyId !== ''),
    validFrom: state.validFrom,
    kind: state.kind === 'correction' ? 'correction' as const : 'change' as const,
    reason: state.reason.trim() || null,
  };
}

/** The scope kinds a profile can be created for, the least specific first. */
export const CREATABLE_SCOPES: readonly ScopeKind[] = ['organization', 'leadership', 'job_family', 'job_level', 'family_level', 'job'];

/** The bar width of a level on a scale of `count` levels, as a percentage. */
export const levelPercent = (level: number, count: number) => (count <= 0 ? 0 : Math.round((Math.min(level, count) / count) * 100));
