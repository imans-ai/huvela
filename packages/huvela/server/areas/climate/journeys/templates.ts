import type { SurveyContent } from '../surveys/domain/content';
import { SURVEY_LOCALES } from '../surveys/kinds';

const text = (en: string, ptBr: string, es: string) => ({ en, 'pt-br': ptBr, es });

export const onboardingContent: SurveyContent = {
  title: text('Onboarding survey', 'Pesquisa de integração', 'Encuesta de incorporación'),
  purpose: text('Help us improve the first months at work.', 'Ajude a melhorar os primeiros meses de trabalho.', 'Ayude a mejorar los primeros meses de trabajo.'),
  locales: [...SURVEY_LOCALES],
  elements: [
    { kind: 'bank', key: 'bank.role_clarity.1' },
    { kind: 'bank', key: 'bank.enablement.1' },
    { kind: 'bank', key: 'bank.manager.1' },
  ],
};

export const exitContent: SurveyContent = {
  title: text('Anonymous exit survey', 'Pesquisa anônima de desligamento', 'Encuesta anónima de salida'),
  purpose: text('Help us improve the experience of working here.', 'Ajude a melhorar a experiência de trabalhar aqui.', 'Ayude a mejorar la experiencia de trabajar aquí.'),
  locales: [...SURVEY_LOCALES],
  elements: [
    { kind: 'bank', key: 'bank.growth.1' },
    { kind: 'bank', key: 'bank.workload.1' },
    { kind: 'bank', key: 'bank.voice_respect.1' },
  ],
};
