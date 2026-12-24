/**
 * Operation group `offer` of the `services` area, server side (ADR 0090): the Service Catalog.
 * Re-exported by the area's entry point.
 *
 * - Registries, from composition files only: `registerService(def)` (a Linked Service, declared by
 *   the area that owns the process), `registerRequestSource(def)` (a source of My requests),
 *   `registerRelatedRecordKind(def)` (a record a Service Request may link to).
 * - Reads: `catalog(ctx, { relationshipId? })`, `service(ctx, { key })`, `myRequests(ctx, { scope,
 *   cursor })`, `searchCatalog` (the search source `services.catalog`), `askHrLink` and
 *   `askHrRecordLinkKind` (the intranet's "Ask HR" link).
 * - HR's overlay: `overrideLinkedService(ctx, { key, … })`, `linkedServiceOverlays(ctx, {})`.
 * - Desk Services, under `huvela.services.configure`: `saveServiceDraft(ctx, { key, terms })`,
 *   `setServiceSettings(ctx, { key, … })`, `publishService(ctx, { key })`, `retireService(ctx, {
 *   key, reason })`, `deskServiceSettings(ctx, {})`. The catalogue lists published Desk Services
 *   beside Linked Services (`kind: 'desk'`).
 * - `routingGaps(ctx, {})`, under `huvela.services.configure`: each routing rule or default Desk of
 *   a published Desk Service whose Desk has no agent covering some Legal Entity it receives.
 * - `registerOffer()`: what the group registers at boot.
 *
 * Hidden: Actor Stage, openers, Permissions, HR's hiding and narrowing Audience, the owner's own
 * condition, grouping and featuring, search ranking, merging sources with a deadline, cursors and
 * the neutralised restricted row.
 */
export { askHrLink, catalog, searchCatalog, service } from './catalog';
export type { AskHrLink, CatalogHit, CatalogView, ServiceView } from './catalog';
export { myRequests, REQUEST_SOURCE_DEADLINE_MS } from './my-requests';
export type { MyRequestView, MyRequestsInput, MyRequestsView } from './my-requests';
export { MAX_ORDER, linkedServiceOverlays, overrideLinkedService } from './overrides';
export type { LinkedServiceSettingView, OverlayView, OverrideLinkedServiceInput } from './overrides';
export { linkedService, linkedServices, relatedRecordKind, requestSources } from './registry';
export type { LinkedService } from './registry';
export { askHrRecordLinkKind, registerRelatedRecordKind, registerRequestSource, registerService } from './ports';
export type {
  AskHrRecordLinkKind, LinkedServiceDefinition, RelatedRecordKindDefinition, RequestSourceDefinition, RequestSourceRequest, RequestSourceRow, SearchTerms,
  ServiceViewerFacts,
} from './ports';
export {
  FEATURED_CAP, FULFILMENTS, LABEL_LOCALES, OPENERS, REQUESTS_PAGE as MY_REQUESTS_PAGE, REQUEST_SCOPES as MY_REQUEST_SCOPES, REQUEST_STATES as MY_REQUEST_STATES,
  SERVICE_CATEGORIES, SERVICE_STAGES,
} from './domain/catalog';
export type {
  Fulfilment, LabelLocale, Opener, RequestScope as MyRequestScope, RequestState as MyRequestState, ServiceCategory, ServiceLabels, ServiceStage,
} from './domain/catalog';
export { SERVICES_CONFIGURE, SERVICES_FOR_ME, deskServiceKind, linkedServiceKind } from './kinds';
export { deskServiceSettings, publishService, retireService, saveServiceDraft, setServiceSettings } from './desk-services';
export type { DeskServiceView, SaveServiceDraftInput, ServiceSettingsInput } from './desk-services';
export {
  DESK_OPENERS, FORM_ITEM_TYPES, MANAGER_SEES, MAX_ANSWER_TEXT, MAX_FORM_ITEMS, MAX_OPTIONS, SERVICE_APPROVALS, SERVICE_DATA_CLASSES, deskServiceKey, isDeskServiceKey,
} from './domain/desk-service';
export type { DeskOpener, FormItem, FormItemType, FormOption, LocalizedText, ManagerSees, ServiceApproval, ServiceDataClass, ServiceTerms } from './domain/desk-service';
export { routingGaps } from './routing-gaps';
export type { RoutingGap } from './routing-gaps';
export { registerOffer } from './registration';
export { servicesTeamSource, teamStatus } from './team';
export type { TeamStatusView } from './team';
export { bulletinSettings, myServiceBulletins, saveBulletin } from './bulletins';
export type { BulletinView, SaveBulletinInput } from './bulletins';
export * as offerInputs from './inputs';
export { catalogSearch, purgeSearchMiss, recentSearchMisses, searchMissKind, searchMissPurge } from './search-misses';
