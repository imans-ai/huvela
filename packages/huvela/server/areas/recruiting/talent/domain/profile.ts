/**
 * The Talent Profile's professional content and its pure check: experience, education, languages
 * with level, links and preferences, all as given by the candidate or typed by a recruiter. Nothing
 * here asks for a birth date, age, sex, marital status, family, religion, photograph, health or
 * criminal record (ADR 0073), and "experience in the same activity" is never a profile field: it is
 * a Selection Criterion checked by the Country Pack.
 */

export interface ProfileExperience {
  readonly title: string;
  readonly organization: string | null;
  /** `YYYY-MM`. */
  readonly from: string | null;
  /** `YYYY-MM`; `null`: current. */
  readonly to: string | null;
  readonly description: string | null;
}

export interface ProfileEducation {
  readonly course: string;
  readonly institution: string | null;
  /** `YYYY-MM`. */
  readonly completedOn: string | null;
}

/** CEFR-like levels, with `native`. */
export const LANGUAGE_LEVELS = ['basic', 'intermediate', 'advanced', 'fluent', 'native'] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export interface ProfileLanguage {
  /** The language's name as written (`Inglês`). */
  readonly language: string;
  readonly level: LanguageLevel;
}

export interface ProfileLink {
  readonly label: string;
  readonly url: string;
}

export const WORK_ARRANGEMENTS = ['on_site', 'hybrid', 'remote'] as const;
export type WorkArrangementPreference = (typeof WORK_ARRANGEMENTS)[number];

export interface ProfilePreferences {
  /** Free text: "from March", "immediate". */
  readonly availability?: string | null;
  readonly noticePeriodDays?: number | null;
  readonly relocation?: boolean | null;
  readonly workArrangements?: readonly WorkArrangementPreference[] | null;
}

export interface ProfileContent {
  readonly headline: string | null;
  readonly summary: string | null;
  readonly experience: readonly ProfileExperience[];
  readonly education: readonly ProfileEducation[];
  readonly languages: readonly ProfileLanguage[];
  readonly links: readonly ProfileLink[];
  readonly preferences: ProfilePreferences;
}

export const PROFILE_LIMITS = { entries: 30, text: 2000, line: 200, tags: 30 } as const;

/** Why a profile is refused: the rule and the field path. */
export interface ProfileProblem {
  readonly rule: 'too_many_entries' | 'text_too_long' | 'entry_title_required' | 'month_invalid' | 'months_reversed' | 'link_invalid' | 'notice_invalid';
  readonly path: readonly (string | number)[];
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const long = (value: string | null | undefined, max: number) => value !== null && value !== undefined && value.length > max;

/** The first problem of a profile's content, or `null`. */
export function profileProblem(content: ProfileContent): ProfileProblem | null {
  if (long(content.headline, PROFILE_LIMITS.line)) return { rule: 'text_too_long', path: ['headline'] };
  if (long(content.summary, PROFILE_LIMITS.text)) return { rule: 'text_too_long', path: ['summary'] };
  for (const key of ['experience', 'education', 'languages', 'links'] as const) {
    if (content[key].length > PROFILE_LIMITS.entries) return { rule: 'too_many_entries', path: [key] };
  }
  for (const [index, entry] of content.experience.entries()) {
    if (entry.title.trim() === '') return { rule: 'entry_title_required', path: ['experience', index, 'title'] };
    if (long(entry.title, PROFILE_LIMITS.line) || long(entry.organization, PROFILE_LIMITS.line)) return { rule: 'text_too_long', path: ['experience', index] };
    if (long(entry.description, PROFILE_LIMITS.text)) return { rule: 'text_too_long', path: ['experience', index, 'description'] };
    for (const field of ['from', 'to'] as const) {
      const value = entry[field];
      if (value !== null && !MONTH.test(value)) return { rule: 'month_invalid', path: ['experience', index, field] };
    }
    if (entry.from !== null && entry.to !== null && entry.to < entry.from) return { rule: 'months_reversed', path: ['experience', index, 'to'] };
  }
  for (const [index, entry] of content.education.entries()) {
    if (entry.course.trim() === '') return { rule: 'entry_title_required', path: ['education', index, 'course'] };
    if (long(entry.course, PROFILE_LIMITS.line) || long(entry.institution, PROFILE_LIMITS.line)) return { rule: 'text_too_long', path: ['education', index] };
    if (entry.completedOn !== null && !MONTH.test(entry.completedOn)) return { rule: 'month_invalid', path: ['education', index, 'completedOn'] };
  }
  for (const [index, entry] of content.languages.entries()) {
    if (entry.language.trim() === '') return { rule: 'entry_title_required', path: ['languages', index, 'language'] };
    if (long(entry.language, PROFILE_LIMITS.line)) return { rule: 'text_too_long', path: ['languages', index, 'language'] };
  }
  for (const [index, entry] of content.links.entries()) {
    if (!/^https:\/\/\S+$/.test(entry.url) || long(entry.url, PROFILE_LIMITS.line)) return { rule: 'link_invalid', path: ['links', index, 'url'] };
    if (entry.label.trim() === '') return { rule: 'entry_title_required', path: ['links', index, 'label'] };
  }
  const notice = content.preferences.noticePeriodDays;
  if (notice !== null && notice !== undefined && (!Number.isInteger(notice) || notice < 0 || notice > 365)) return { rule: 'notice_invalid', path: ['preferences', 'noticePeriodDays'] };
  if (long(content.preferences.availability, PROFILE_LIMITS.line)) return { rule: 'text_too_long', path: ['preferences', 'availability'] };
  return null;
}

/** Trims every text of a profile, empty texts becoming `null`. */
export function tidyProfile(content: ProfileContent): ProfileContent {
  const tidy = (value: string | null | undefined): string | null => {
    const trimmed = value?.trim() ?? '';
    return trimmed === '' ? null : trimmed;
  };
  return {
    headline: tidy(content.headline),
    summary: tidy(content.summary),
    experience: content.experience.map(entry => ({ title: entry.title.trim(), organization: tidy(entry.organization), from: tidy(entry.from), to: tidy(entry.to), description: tidy(entry.description) })),
    education: content.education.map(entry => ({ course: entry.course.trim(), institution: tidy(entry.institution), completedOn: tidy(entry.completedOn) })),
    languages: content.languages.map(entry => ({ language: entry.language.trim(), level: entry.level })),
    links: content.links.map(entry => ({ label: entry.label.trim(), url: entry.url.trim() })),
    preferences: {
      availability: tidy(content.preferences.availability),
      noticePeriodDays: content.preferences.noticePeriodDays ?? null,
      relocation: content.preferences.relocation ?? null,
      workArrangements: content.preferences.workArrangements ?? [],
    },
  };
}
