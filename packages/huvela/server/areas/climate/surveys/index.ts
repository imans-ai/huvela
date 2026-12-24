/**
 * Operation group `surveys` of the `climate` area, server side, re-exported by the area's entry
 * point.
 *
 * - Design: `saveSurveyDraft`, `publishSurvey`, `archiveSurvey`; reads `surveys`, `survey`.
 * - The Question Bank: `bankItems`, `saveBankItem` (a key never changes meaning).
 * - `templates`: the shipped general climate, pulse and eNPS templates.
 *
 * Hidden: the shipped bank (CC0) and its keys, the engine item ids derived from bank keys, the
 * publishing rules (locales, 60 items, one eNPS item, three open questions, which kinds may write
 * their own choice items), the estimated minutes, and the questionnaire versions published from
 * each revision with the earlier items kept hidden.
 */
export { archiveSurvey, publishSurvey, questionnaireKeyOf, saveSurveyDraft, survey, surveys } from './surveys';
export type { SaveSurveyDraftInput, SurveyListItem, SurveyRevisionView, SurveyView } from './surveys';
export { bankItems, saveBankItem } from './bank';
export type { BankItemView, SaveBankItemInput } from './bank';
export { SHIPPED_TEMPLATES, TEMPLATE_KEYS, templates } from './templates';
export type { SurveyTemplate, SurveyTemplateView, TemplateKey } from './templates';
export { ENPS_KEY, SHIPPED_ITEMS, SHIPPED_THEMES } from './bank-shipped';
export {
  BANK_ITEM_TYPES, MAX_ITEMS, MAX_OPEN_QUESTIONS, OWN_ITEM_TYPES, POLARITIES, SURVEY_KINDS, estimatedMinutes, itemIdOf,
} from './domain/content';
export type { BankItem, BankItemType, ContentIssue, OwnItemType, Polarity, SurveyContent, SurveyElement, SurveyKind } from './domain/content';
export { SURVEY_STATES } from './schema';
export type { SurveyState } from './schema';
export { CLIMATE_MANAGE, CLIMATE_VIEW, LISTENING_OWNER_PROFILE, SURVEY_LOCALES } from './kinds';
export { registerSurveys } from './registration';
export * as surveysInputs from './inputs';
