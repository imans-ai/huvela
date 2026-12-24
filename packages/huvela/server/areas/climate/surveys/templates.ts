/**
 * The Survey templates Huvela ships for Rounds: a general climate survey, a pulse and an eNPS
 * survey, built from the shipped Question Bank. Each carries the fixed note that a climate survey
 * is not a psychosocial risk assessment, and the notes the countries of the Organization's Legal
 * Entities add (`climate.surveyNotes`; in Brazil, NR-1). There are also onboarding and exit
 * templates for journeys and a mood template; none for return from leave or a Suggestion Box.
 */
import { defineQuery } from '../../../kernel/http';
import { exitContent, onboardingContent } from '../journeys/templates';
import { ENPS_KEY, MOOD_KEY, SHIPPED_HEADINGS, SHIPPED_OPEN_QUESTIONS } from './bank-shipped';
import { type SurveyContent, type SurveyElement, type SurveyKind, estimatedMinutes } from './domain/content';
import { CLIMATE_VIEW, type LocalizedText, SURVEY_LOCALES, requirePermission } from './kinds';
import { templateNotes } from './notes';

export const TEMPLATE_KEYS = ['general_climate', 'pulse', 'enps', 'onboarding', 'exit', 'mood'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export interface SurveyTemplate {
  readonly key: TemplateKey;
  readonly kind: SurveyKind;
  /** `huvela.climate.surveys.templates.<key>.name` and `.description`. */
  readonly labelKey: string;
  readonly content: SurveyContent;
  readonly minutes: number;
  /** The fixed note every template carries. */
  readonly noteKey: string;
}

/** A template as `templates` returns it, with the notes the Organization's countries add. */
export interface SurveyTemplateView extends SurveyTemplate {
  /** Copy keys of the countries' template notes (`climate.surveyNotes`); none for most countries. */
  readonly countryNoteKeys: readonly string[];
}

const t = (en: string, ptBr: string, es: string): LocalizedText => ({ 'pt-br': ptBr, en, es });
const bank = (key: string): SurveyElement => ({ kind: 'bank', key });
const three = (theme: string) => [1, 2, 3].map(n => bank(`bank.${theme}.${n}`));
const heading = (id: string, text: LocalizedText): SurveyElement => ({ kind: 'heading', id, text });
const open = (id: string, text: LocalizedText): SurveyElement => ({ kind: 'open', id, text });

const NOTE_KEY = 'huvela.climate.surveys.templates.not_psychosocial';
const LOCALES = [...SURVEY_LOCALES];

const GENERAL: SurveyContent = {
  title: t('Climate survey', 'Pesquisa de clima', 'Encuesta de clima'),
  purpose: t(
    'Tell us how working here feels, so that each area can decide what to improve.',
    'Conte como é trabalhar aqui, para que cada área decida o que melhorar.',
    'Cuéntenos cómo es trabajar aquí, para que cada área decida qué mejorar.',
  ),
  locales: LOCALES,
  elements: [
    heading('work', SHIPPED_HEADINGS.work),
    ...three('role_clarity'),
    ...three('enablement'),
    ...three('workload'),
    ...three('growth'),
    heading('team', SHIPPED_HEADINGS.team),
    ...three('manager'),
    ...three('teamwork'),
    ...three('recognition'),
    ...three('voice_respect'),
    heading('company', SHIPPED_HEADINGS.company),
    ...three('communication'),
    ...three('fairness_inclusion'),
    ...three('leadership_direction'),
    ...three('purpose_pride'),
    bank(ENPS_KEY),
    heading('open', SHIPPED_HEADINGS.open),
    open('improve', SHIPPED_OPEN_QUESTIONS.improve),
    open('keep', SHIPPED_OPEN_QUESTIONS.keep),
  ],
};

const PULSE: SurveyContent = {
  title: t('Pulse survey', 'Pesquisa pulso', 'Encuesta de pulso'),
  purpose: t(
    'A few quick questions to follow how things are changing between climate surveys.',
    'Algumas perguntas rápidas para acompanhar como as coisas mudam entre as pesquisas de clima.',
    'Algunas preguntas rápidas para seguir cómo cambian las cosas entre las encuestas de clima.',
  ),
  locales: LOCALES,
  elements: [
    bank(ENPS_KEY),
    bank('bank.workload.1'),
    bank('bank.manager.1'),
    bank('bank.recognition.1'),
    bank('bank.communication.1'),
    bank('bank.growth.1'),
    bank('bank.voice_respect.1'),
    open('anything', SHIPPED_OPEN_QUESTIONS.anything),
  ],
};

const ENPS: SurveyContent = {
  title: t('eNPS survey', 'Pesquisa eNPS', 'Encuesta eNPS'),
  purpose: t(
    'One question on whether you would recommend the company as a place to work, and why.',
    'Uma pergunta sobre se você recomendaria a empresa como lugar para trabalhar, e por quê.',
    'Una pregunta sobre si recomendaría la empresa como lugar de trabajo, y por qué.',
  ),
  locales: LOCALES,
  elements: [bank(ENPS_KEY), open('reason', SHIPPED_OPEN_QUESTIONS.enps_reason)],
};

const template = (key: TemplateKey, kind: SurveyKind, content: SurveyContent): SurveyTemplate => ({
  key,
  kind,
  labelKey: key === 'mood' ? 'huvela.climate.listening.mood' : key === 'onboarding' || key === 'exit' ? `huvela.climate.journeys.templates.${key}` : `huvela.climate.surveys.templates.${key}`,
  content,
  minutes: estimatedMinutes(content.elements),
  noteKey: NOTE_KEY,
});

export const SHIPPED_TEMPLATES: readonly SurveyTemplate[] = [
  template('general_climate', 'climate', GENERAL),
  template('pulse', 'pulse', PULSE),
  template('enps', 'enps', ENPS),
  template('onboarding', 'journey', onboardingContent),
  template('exit', 'journey', exitContent),
  template('mood', 'pulse', {
    title: t('Mood check-in', 'Como você está?', '¿Cómo está?'),
    purpose: t('A quick anonymous check-in about how work feels.', 'Uma pergunta rápida e anônima sobre como você se sente no trabalho.', 'Una pregunta rápida y anónima sobre cómo se siente en el trabajo.'),
    locales: LOCALES,
    elements: [bank(MOOD_KEY)],
  }),
];

/** The shipped templates: a Survey starts from one, and HR changes it before publishing. */
export const templates = defineQuery('climate.templates', async (ctx, _input: Record<string, never>): Promise<readonly SurveyTemplateView[]> => {
  requirePermission(ctx, CLIMATE_VIEW);
  const countryNoteKeys = await templateNotes(ctx);
  return SHIPPED_TEMPLATES.map(template => ({ ...template, countryNoteKeys }));
});
