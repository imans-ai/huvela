/**
 * From a review's forms and answers to its scoring input, its released content and its Result
 * Document (ADR 0102). Pure.
 *
 * - `scoringInputOf`: the template's rated sections with the items each Relation's form asked, the
 *   matrix weights and the answers (a Relation not available counts as `null`).
 * - `assessedLevels`: per competency rated in the manager's answers, the level to record with
 *   `competencies.recordAssessments` (the Reviewing Manager's answers only).
 * - `releasedContent`: what the Result Document shows: the person's own answers beside the
 *   manager's, section results as labels, competency levels against expected, the Conclusion and
 *   the Final Rating label. Never the Computed Value or the suggestion.
 * - `renderResultDocument`: that content as escaped HTML in one locale, stored once at release.
 */
import {
  DEFAULT_MIN_COVERAGE, type FormItem, type FormView, type Relation, type TemplateDefinition, isRated, relationWeight,
} from '../../templates/domain/definition';
import { type LocalizedText, textIn } from '../../templates/domain/localized-text';
import type { RatingLabel } from '../../templates/domain/scale';
import type { GoalSnapshot } from '../../templates/domain/goals';
import type { PooledInput } from './pooling';
import { type ScoredAnswer, type ScoringInput, type SectionResult, sectionLabel } from './score';

export type { Explanation } from './score';

/** A Relation's answers by questionnaire item id, as the engine returns them. */
export type AnswerMap = Readonly<Record<string, unknown>>;

/** `null`: the Relation is not available; `undefined`: it did not answer. */
export type RelationAnswers = Readonly<Partial<Record<Relation, AnswerMap | null>>>;

const scored = (value: unknown): ScoredAnswer => (typeof value === 'number' || value === 'not_applicable' ? value : null);

/** The scoring input of a review. */
export function scoringInputOf(input: {
  readonly definition: TemplateDefinition;
  readonly forms: Readonly<Partial<Record<Relation, FormView>>>;
  readonly answers: RelationAnswers;
  readonly anonymous?: PooledInput | null;
  readonly goals?: GoalSnapshot | null;
}): ScoringInput {
  const sections = input.definition.sections.filter(isRated).flatMap((entry) => {
    const items = new Map<string, FormItem>();
    const relations: { relation: Relation; weight: number }[] = [];
    for (const relation of input.definition.relations) {
      const weight = relationWeight(entry, relation);
      const form = input.forms[relation];
      const section = form?.sections.find(candidate => candidate.id === entry.id);
      if (weight === null || !section) continue;
      relations.push({ relation, weight });
      for (const item of section.items) if (item.kind === 'rating') items.set(item.id, item);
    }
    if (items.size === 0) return [];
    return [{
      id: entry.id,
      weight: entry.weight,
      computable: entry.instrument !== 'questions' || entry.computable,
      minCoverage: entry.instrument === 'goals' ? DEFAULT_MIN_COVERAGE : entry.minCoverage ?? DEFAULT_MIN_COVERAGE,
      relations,
      items: [...items.values()].map((item) => {
        const values = item.points.map(point => point.value);
        return { id: item.id, weight: item.weight, min: Math.min(...values), max: Math.max(...values) };
      }),
    }];
  });
  const answers: Partial<Record<Relation, Readonly<Record<string, ScoredAnswer>> | null>> = {};
  for (const relation of ['self', 'manager'] as const) {
    const given = input.answers[relation];
    if (given === null) answers[relation] = null;
    else if (given) answers[relation] = Object.fromEntries(Object.entries(given).map(([key, value]) => [key, scored(value)]));
  }
  const goalSections = input.definition.sections.flatMap(entry => entry.instrument === 'goals' && entry.scoring === 'attainment'
    ? [{ id: entry.id, weight: entry.weight, cap: entry.cap ?? 1 }]
    : []);
  const missingRatedGoals = input.definition.sections.flatMap(entry => entry.instrument === 'goals' && entry.scoring !== 'attainment'
    && !sections.some(section => section.id === entry.id)
    ? [entry.id]
    : []);
  return { sections, answers, anonymous: input.anonymous ?? null, goalSections, goals: input.goals, missingRatedGoals };
}

export interface AssessedLevel {
  readonly competencyVersionId: string;
  readonly scaleVersionId: string;
  readonly level: number;
}

/** The competency levels the Reviewing Manager gave, for the competencies module. */
export function assessedLevels(form: FormView | undefined, answers: AnswerMap | null | undefined): AssessedLevel[] {
  if (!form || !answers) return [];
  return form.sections.flatMap(entry => entry.items).flatMap((item) => {
    const value = answers[item.id];
    if (!item.competency || typeof value !== 'number') return [];
    return [{ competencyVersionId: item.competency.versionId, scaleVersionId: item.competency.scaleVersionId, level: value }];
  });
}

/** One Relation's answer to one item, as the document shows it. */
export interface ReleasedAnswer {
  readonly point: number | null;
  readonly label: LocalizedText | null;
  readonly notApplicable: boolean;
  /** The comment asked at or below a point, or the text of a comment item. */
  readonly text: string | null;
}

export interface ReleasedItem {
  readonly id: string;
  readonly kind: 'rating' | 'comment';
  readonly text: LocalizedText;
  readonly answers: Readonly<Partial<Record<Relation, ReleasedAnswer>>>;
  readonly competency: { readonly expectedLevel: number; readonly expectedName: LocalizedText | null } | null;
}

export interface ReleasedSection {
  readonly id: string;
  readonly title: LocalizedText;
  /** The section's result as a label of the Rating Scale; none for commentary or development-only. */
  readonly label: { readonly code: string; readonly name: LocalizedText } | null;
  readonly items: readonly ReleasedItem[];
}

export interface ReleasedContent {
  readonly cycleName: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly templateName: LocalizedText;
  readonly reviewee: string;
  readonly reviewingManager: string | null;
  readonly relations: readonly Relation[];
  readonly sections: readonly ReleasedSection[];
  readonly conclusion: { readonly summary: string };
  /** The Final Rating's label; none: no rating (development-only or without rating). */
  readonly finalRating: { readonly code: string; readonly name: LocalizedText } | null;
  readonly selfNotAvailable: boolean;
  readonly goals?: GoalSnapshot;
}

function releasedAnswer(item: FormItem, answers: AnswerMap | null | undefined): ReleasedAnswer | null {
  if (!answers) return null;
  const value = answers[item.id];
  if (item.kind === 'comment') return typeof value === 'string' && value.trim() ? { point: null, label: null, notApplicable: false, text: value } : null;
  const comment = item.comment ? answers[item.comment.itemId] : undefined;
  if (value === 'not_applicable') return { point: null, label: null, notApplicable: true, text: null };
  if (typeof value !== 'number') return null;
  return {
    point: value,
    label: item.points.find(point => point.value === value)?.label ?? null,
    notApplicable: false,
    text: typeof comment === 'string' && comment.trim() ? comment : null,
  };
}

/** What the Result Document shows, from the forms, answers, section results and Conclusion. */
export function releasedContent(input: {
  readonly cycleName: string;
  readonly period: { readonly from: string; readonly to: string };
  readonly templateName: LocalizedText;
  readonly reviewee: string;
  readonly reviewingManager: string | null;
  readonly forms: Readonly<Partial<Record<Relation, FormView>>>;
  readonly answers: RelationAnswers;
  readonly sectionResults: readonly SectionResult[];
  readonly labels: readonly RatingLabel[] | null;
  readonly summary: string;
  readonly finalRating: RatingLabel | null;
  readonly goals?: GoalSnapshot | null;
}): ReleasedContent {
  const order: string[] = [];
  const sections = new Map<string, { title: LocalizedText; items: Map<string, ReleasedItem> }>();
  const relations = (['self', 'manager'] as const).filter(relation => input.forms[relation]);
  for (const relation of relations) {
    for (const entry of input.forms[relation]!.sections) {
      if (!sections.has(entry.id)) {
        sections.set(entry.id, { title: entry.title, items: new Map() });
        order.push(entry.id);
      }
      const target = sections.get(entry.id)!;
      for (const item of entry.items) {
        const answer = releasedAnswer(item, input.answers[relation]);
        const existing = target.items.get(item.id);
        const expected = item.competency ? item.points.find(point => point.value === item.competency!.expectedLevel)?.label ?? null : null;
        target.items.set(item.id, {
          id: item.id,
          kind: item.kind,
          text: item.text,
          answers: { ...existing?.answers, ...(answer ? { [relation]: answer } : {}) },
          competency: item.competency ? { expectedLevel: item.competency.expectedLevel, expectedName: expected } : null,
        });
      }
    }
  }
  return {
    cycleName: input.cycleName,
    period: input.period,
    templateName: input.templateName,
    reviewee: input.reviewee,
    reviewingManager: input.reviewingManager,
    relations,
    sections: order.map((id) => {
      const entry = sections.get(id)!;
      const result = input.sectionResults.find(candidate => candidate.id === id) ?? null;
      const label = input.labels && result ? sectionLabel(result.value, input.labels) : null;
      return { id, title: entry.title, label: label ? { code: label.code, name: label.name } : null, items: [...entry.items.values()] };
    }),
    conclusion: { summary: input.summary },
    finalRating: input.finalRating ? { code: input.finalRating.code, name: input.finalRating.name } : null,
    selfNotAvailable: input.answers.self === null,
    ...(input.goals ? { goals: input.goals } : {}),
  };
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The fixed words of the document, per locale (the product's own copy). */
const WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'pt-br': {
    title: 'Resultado da avaliação de desempenho', period: 'Período avaliado', reviewee: 'Pessoa avaliada', manager: 'Gestor avaliador', final: 'Avaliação final',
    noRating: 'Sem avaliação final', conclusion: 'Conclusão', self: 'Autoavaliação', managerAnswer: 'Gestor', notApplicable: 'Não se aplica', expected: 'Esperado',
    selfNotAvailable: 'A autoavaliação não estava disponível.', noAnswer: '—',
    goals: 'Metas', goalContext: 'Metas de contexto (não avaliadas)', unmeasured: 'Sem medição', provisional: 'Provisório',
  },
  'en': {
    title: 'Performance review result', period: 'Assessment period', reviewee: 'Person reviewed', manager: 'Reviewing manager', final: 'Final rating',
    noRating: 'No final rating', conclusion: 'Conclusion', self: 'Self-review', managerAnswer: 'Manager', notApplicable: 'Not applicable', expected: 'Expected',
    selfNotAvailable: 'The self-review was not available.', noAnswer: '—',
    goals: 'Goals', goalContext: 'Context goals (not scored)', unmeasured: 'Unmeasured', provisional: 'Provisional',
  },
  'es': {
    title: 'Resultado de la evaluación de desempeño', period: 'Período evaluado', reviewee: 'Persona evaluada', manager: 'Responsable evaluador', final: 'Valoración final',
    noRating: 'Sin valoración final', conclusion: 'Conclusión', self: 'Autoevaluación', managerAnswer: 'Responsable', notApplicable: 'No aplica', expected: 'Esperado',
    selfNotAvailable: 'La autoevaluación no estaba disponible.', noAnswer: '—',
    goals: 'Metas', goalContext: 'Metas de contexto (sin puntuación)', unmeasured: 'Sin medición', provisional: 'Provisional',
  },
};

function answerHtml(answer: ReleasedAnswer | undefined, words: Readonly<Record<string, string>>, locale: string): string {
  if (!answer) return escape(words.noAnswer!);
  if (answer.notApplicable) return escape(words.notApplicable!);
  const parts: string[] = [];
  if (answer.label) parts.push(`<strong>${escape(textIn(answer.label, locale))}</strong>`);
  if (answer.text) parts.push(`<span>${escape(answer.text)}</span>`);
  return parts.join('<br>') || escape(words.noAnswer!);
}

/** The Result Document as escaped HTML in one locale. */
export function renderResultDocument(content: ReleasedContent, locale: string): string {
  const words = WORDS[locale] ?? WORDS['pt-br']!;
  const lines: string[] = [
    '<!doctype html>',
    `<html lang="${escape(locale)}"><head><meta charset="utf-8"><title>${escape(words.title!)}</title></head><body>`,
    `<h1>${escape(words.title!)}</h1>`,
    `<p>${escape(content.cycleName)} · ${escape(textIn(content.templateName, locale))}</p>`,
    `<p>${escape(words.period!)}: ${escape(content.period.from)} – ${escape(content.period.to)}</p>`,
    `<p>${escape(words.reviewee!)}: ${escape(content.reviewee)}</p>`,
  ];
  if (content.reviewingManager) lines.push(`<p>${escape(words.manager!)}: ${escape(content.reviewingManager)}</p>`);
  lines.push(`<h2>${escape(words.final!)}</h2>`, `<p><strong>${escape(content.finalRating ? textIn(content.finalRating.name, locale) : words.noRating!)}</strong></p>`);
  lines.push(`<h2>${escape(words.conclusion!)}</h2>`, `<p>${escape(content.conclusion.summary)}</p>`);
  if (content.selfNotAvailable) lines.push(`<p>${escape(words.selfNotAvailable!)}</p>`);
  if (content.goals) {
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
    lines.push(`<h2>${escape(words.goals!)}</h2>`, '<ul>');
    for (const goal of content.goals.goals) {
      const attainment = goal.attainment === null ? words.unmeasured! : percent.format(goal.attainment);
      lines.push(`<li>${escape(goal.title)}: ${escape(attainment)}${goal.final ? '' : ` (${escape(words.provisional!)})`}</li>`);
    }
    lines.push('</ul>');
    if (content.goals.context.length > 0) {
      lines.push(`<h3>${escape(words.goalContext!)}</h3>`, '<ul>', ...content.goals.context.map(goal => `<li>${escape(goal.title)}</li>`), '</ul>');
    }
  }
  for (const section of content.sections) {
    lines.push(`<h2>${escape(textIn(section.title, locale))}${section.label ? ` · ${escape(textIn(section.label.name, locale))}` : ''}</h2>`);
    for (const item of section.items) {
      lines.push(`<h3>${escape(textIn(item.text, locale))}</h3>`);
      if (item.competency?.expectedName) lines.push(`<p>${escape(words.expected!)}: ${escape(textIn(item.competency.expectedName, locale))}</p>`);
      lines.push('<ul>');
      for (const relation of content.relations) {
        lines.push(`<li>${escape(relation === 'self' ? words.self! : words.managerAnswer!)}: ${answerHtml(item.answers[relation], words, locale)}</li>`);
      }
      lines.push('</ul>');
    }
  }
  lines.push('</body></html>');
  return lines.join('\n');
}
