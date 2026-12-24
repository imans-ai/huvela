/**
 * Operation group `desk` of the `services` area, server side (ADR 0091): the Desks and the agents'
 * desk. Re-exported by the area's entry point.
 *
 * - `saveDesk(ctx, { key, name, profiles, members?, leads?, fallback? })` and `desks(ctx, {})`,
 *   under `huvela.services.configure`.
 * - `worklist(ctx, { view, q?, service?, category?, desk?, state?, legalEntity?, origin?,
 *   assignee?, page?, pageSize? })`: the agent's worklist with its views (Mine, Unassigned,
 *   Waiting on requester, On hold, To tell, Routing gaps for leads, All my Desks) and filters.
 * - `requesterPanel(ctx, { requestId })`: what the agent may know about the person who asked.
 * - `saveReplyTemplate(ctx, { deskKey, key, locale, title, body, retired? })`,
 *   `replyTemplates(ctx, { deskKey? })` and `replyTemplatesFor(ctx, { requestId })`.
 * - `registerDesk()`: what the group registers at boot.
 *
 * Hidden: the profile keys that make nobody an agent, the member list that narrows the profiles'
 * holders, the one fallback Desk; the two keys on every list, the metadata-only routing gaps, the
 * Grant that limits the panel; the template fields and their filling.
 */
export { desks, saveDesk } from './desks';
export { lookupIssuedDocument } from './issued-letters';
export type { DeskView, SaveDeskInput } from './desks';
export { MAX_DESK_LEADS, MAX_DESK_MEMBERS, MAX_DESK_NAME, MAX_DESK_PROFILES, NEVER_AGENT_PROFILES } from './domain/desk';
export { MAX_TEMPLATE_BODY, MAX_TEMPLATE_TITLE, TEMPLATE_FIELDS, TEMPLATE_LOCALES } from './domain/reply-template';
export type { TemplateField, TemplateLocale } from './domain/reply-template';
export { SERVICES_HANDLE, deskKind } from './kinds';
export { PANEL_REQUESTS, requesterPanel } from './panel';
export type { RequesterEmployment, RequesterPanel } from './panel';
export { replyTemplates, replyTemplatesFor, saveReplyTemplate } from './reply-templates';
export type { FilledTemplate, ReplyTemplateView, SaveReplyTemplateInput } from './reply-templates';
export { WORKLIST_SCAN, WORKLIST_VIEWS, worklist } from './worklist';
export type { WorklistInput, WorklistOptions, WorklistPage, WorklistRow, WorklistView } from './worklist';
export { WORKLIST_KEY } from './worklist-errors';
export { registerDesk } from './registration';
export * as deskInputs from './inputs';
export { myContactPreference, setContactPreference, supervisorContacts } from './contact';
export type { ContactPreference, SetContactPreferenceInput } from './contact';
export { report, reportInput } from './report';
export type { ReportInput, ReportRow } from './report';
