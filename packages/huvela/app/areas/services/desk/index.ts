/**
 * Operation group `desk` of the `services` area, client side: the settings of Desks (`useDesks`,
 * `DeskForm`) and Desk Services (`useDeskServices`, `useDeskServiceCommands`, `DeskServiceForm`),
 * routing (`useServiceRouting`, `useRoutingGaps`, `RoutingSettings`), and the agents' desk: the
 * worklist (`useWorklist`), claim and assignment (`useAssignment`), the requester panel
 * (`RequesterPanel`) and Reply Templates (`useReplyTemplates`, `ReplyTemplateMenu`,
 * `ReplyTemplateForm`). Re-exported by the area's client entry. Never imports `server/`;
 * `./types.ts` and `./worklist-types.ts` mirror the routes.
 */
export { useDeskServiceCommands, useDeskServices, useDesks, useSaveDesk } from './queries';
export { DATA_LOCALES, deskEditorState, deskInputOf, newQuestion, serviceEditorState, settingsOf, termsOf } from './editor';
export type { DeskEditorState, QuestionState, ServiceEditorState } from './editor';
export { DESK_OPENERS, DESK_SERVICE_STATES, SERVICE_DATA_CLASSES } from './types';
export type { DeskServiceState, DeskServiceView, DeskView, ServiceTermsView } from './types';
export {
  useAssignment, useFilledTemplates, useReplyTemplates, useRequesterPanel, useRoutingGaps, useSaveReplyTemplate, useServiceRouting, useSetRouting, useWorklist,
} from './worklist-queries';
export {
  REQUEST_ORIGINS, TEMPLATE_FIELDS, TEMPLATE_LOCALES, WORKLIST_FILTERS, WORKLIST_STATES, WORKLIST_VIEWS,
} from './worklist-types';
export type {
  FilledTemplate, ReplyTemplateView, ReplyTemplatesView, RequesterPanelView, RoutingCondition, RoutingGapView, SaveTemplateInput, ServiceRoutingList,
  ServiceRoutingView, TemplateLocale, WorklistFilters, WorklistPage, WorklistRow, WorklistView,
} from './worklist-types';
export { RULE_KINDS, conditionOf, moved, ruleKindOf, rulesInputOf, stateOf } from './routing';
export type { RuleKind, RuleState } from './routing';
export { default as DeskForm } from './DeskForm.vue';
export { default as DeskServiceForm } from './DeskServiceForm.vue';
export { default as LevelSettings } from './LevelSettings.vue';
export { default as ReplyTemplateForm } from './ReplyTemplateForm.vue';
export { default as ReplyTemplateMenu } from './ReplyTemplateMenu.vue';
export { default as RequesterPanel } from './RequesterPanel.vue';
export { default as RoutingSettings } from './RoutingSettings.vue';
export { default as MyContactPreference } from './MyContactPreference.vue';
