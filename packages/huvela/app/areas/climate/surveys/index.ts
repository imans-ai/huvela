/**
 * Operation group `surveys` of the `climate` area, client side: the Survey list, the editor with
 * the Question Bank and the templates, and the Survey's Rounds and Series. Re-exported by the
 * area's client entry. Never imports `server/`.
 */
export { MAX_OPEN_QUESTIONS, SURVEY_KINDS, SURVEY_LOCALES, TEMPLATE_KEYS, availableByTheme, estimatedMinutes, itemIdOf, localized, moveElement, nextElementId } from './model';
export type { BankItemView, ContentIssue, LocalizedText, SurveyContent, SurveyElement, SurveyKind, SurveyListItem, SurveyState, SurveyTemplate, SurveyView, TemplateKey } from './model';
export { CLIMATE_API, useBankItems, useClimateCommand, useSurvey, useSurveyTemplates, useSurveys } from './queries';
export { default as SurveysScreen } from './SurveysScreen.vue';
export { default as SurveyEditor } from './SurveyEditor.vue';
export { default as QuestionBank } from './QuestionBank.vue';
