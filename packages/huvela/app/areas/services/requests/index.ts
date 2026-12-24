/**
 * Operation group `requests` of the `services` area, client side: a Desk Service's form
 * (`useServiceForm`, `ServiceFormFields`), the requester's thread (`useMyServiceRequest`,
 * `useMyRequestActions`), the Desk's view and lists (`useDeskRequest`, `useDeskRequests`,
 * `useDeskActions`), assisted intake (`useIntakeServices`, `useSubmitRequest`) and `RequestThread`.
 * Re-exported by the area's client entry. Never imports `server/`; `./types.ts` mirrors the routes.
 */
export {
  useDeskActions, useDeskRequest, useDeskRequests, useFollowUp, useIntakeServices, useMyRequestActions, useMyServiceRequest, useSaveDraft, useServiceForm, useSubmitRequest,
} from './queries';
export { answerText, answersOf, dataLocaleOf, formState, localized, missingAnswers } from './form';
export type { FormState } from './form';
export { deskServiceName, deskStateColor, localDate, localDateTime, requesterStateColor } from './labels';
export {
  AGENT_HOLD_REASONS, AGENT_RESOLUTION_CODES, ASSISTED_CHANNELS, DELIVERY_OUTCOMES, DESK_LIST_VIEWS, DESK_STATES, FORM_ITEM_TYPES, RECORDED_METHODS, REQUESTER_STATES,
} from './types';
export type {
  AnswerView, AssistedChannel, DeskListView, DeskMessageView, DeskOpener, DeskRequestDetail, DeskRequestList, DeskRequestRow, DeskState, FormItem, FormItemType,
  IntakeServiceView, LocalizedText, MessageView, MyRequestDetail, RequesterState, ServiceFormView, StoredAnswer, SubmitInput, SubmitResult,
} from './types';
export { default as RequestThread } from './RequestThread.vue';
export { default as ServiceFormFields } from './ServiceFormFields.vue';
export { default as KioskServices } from './KioskServices.vue';
