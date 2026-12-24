import type { SurveyContent } from '../surveys/domain/content';
import { SURVEY_LOCALES } from '../surveys/kinds';

const t = (en: string, ptBr: string, es: string) => ({ en, 'pt-br': ptBr, es });

export const SUGGESTION_TOPICS = ['work_environment', 'processes', 'benefits', 'facilities', 'other'] as const;
export type SuggestionTopic = (typeof SUGGESTION_TOPICS)[number];
export const SUGGESTION_TEXT = 'x_suggestion';
export const SUGGESTION_TOPIC = 'x_topic';

const [work, processes, benefits, facilities, other] = SUGGESTION_TOPICS;

export const suggestionContent: SurveyContent = {
  title: t('Suggestion Box', 'Caixa de sugestões', 'Buzón de sugerencias'),
  purpose: t('Suggest an improvement anonymously.', 'Sugira uma melhoria de forma anônima.', 'Sugiera una mejora de forma anónima.'),
  locales: SURVEY_LOCALES,
  elements: [
    { kind: 'open', id: 'suggestion', text: t('What would you improve?', 'O que você melhoraria?', '¿Qué mejoraría?') },
    { kind: 'own', id: 'topic', type: 'single_choice', text: t('Topic (optional)', 'Tema (opcional)', 'Tema (opcional)'), options: [
      { id: work, text: t('Work environment', 'Ambiente de trabalho', 'Entorno de trabajo') },
      { id: processes, text: t('Processes', 'Processos', 'Procesos') },
      { id: benefits, text: t('Benefits', 'Benefícios', 'Beneficios') },
      { id: facilities, text: t('Facilities', 'Instalações', 'Instalaciones') },
      { id: other, text: t('Other', 'Outro', 'Otro') },
    ] },
  ],
};
