/**
 * Server entry point of the `agenda` kernel module: the DP calendar (ADR 0033).
 *
 * The module's only public surface (ADR 0010). Every area feeds the calendar through a registry;
 * the module merges, times and filters what they answer and stores only what no source owns.
 *
 * - Sources, from an area's composition file: `registerAgendaSource({ code, area, families,
 *   authoritative, items(ctx, { from, to, legalEntityIds }) })`. A source answers its items for the
 *   window (a stable key, a family, a kind, the local due date, the explanation of its rule, the
 *   owner's completion and evidence, a link, the Data Class of its subject, a count for a group),
 *   or `not_covered`. It never applies access and never computes timing. `families` are codes of
 *   `AGENDA_FAMILIES`. One source per family; an authoritative source replaces a non-authoritative
 *   one for the same family.
 * - The Inbox source `agenda.due_items`: what the viewer answers for that is due soon or overdue.
 * - Read: `agendaItems(ctx, { from, to, legalEntityIds?, families?, responsible?, timing? })` over at
 *   most thirteen months: the items the reader may see, with timing (`upcoming`, `due_soon`,
 *   `overdue`, `missed`, `closed`), responsible and evidence, how each source fared, and the empty
 *   cells of the matrix. Counts are taken after access.
 * - Organization items: `saveOrganizationItem`, `removeOrganizationItem`, `organizationItems`.
 * - Responsibility Matrix: `setResponsibility`, `responsibilities(ctx, { legalEntityId, on? })`.
 * - Marks on items of non-authoritative sources and of the Organization: `markItem`, `unmarkItem`.
 * - The daily digest `agenda.digest` (due work) and the notification types `agenda.digest` and
 *   `agenda.statutory_overdue`; the Home card `agenda.due-this-week`.
 * - Country Packs ship a statutory calendar as the dataset `agenda.statutory-calendar` (shape in
 *   `ports.ts`); `registerAgenda({ statutoryCalendars })` turns each into a non-authoritative source.
 *
 * Hidden: merging and superseding sources, expanding recurring rules on each Legal Entity's calendar,
 * timing in the entity's zone, marks following item keys, access applied through the access kernel
 * before counting (a reader without the subject's Data Class sees the date, the Legal Entity and
 * "restricted item"; a `health_clinical` item is omitted), resolving responsibility to people, and
 * reporting sources that failed or do not cover the window.
 */
export { MAX_WINDOW_MONTHS, TIMINGS } from './domain/agenda';
export type { Holder, OrganizationSchedule, Recurrence, ResponsibleFilter, Timing } from './domain/agenda';
export { AGENDA_FAMILIES, COMPLETIONS, ITEM_KINDS, STATUTORY_CALENDAR_DATASET } from './ports';
export type {
  AgendaFamily, AgendaFamilyCode, AgendaItem, AgendaSourceDefinition, Completion, ItemEvidence, ItemExplanation, ItemKind, ItemParams, ItemSubject, SourceAnswer,
  SourceQuery, StatutoryCalendarContent, StatutoryDeadline, StatutoryRule,
} from './ports';
export { MARK_COMPLETIONS } from './schema';
export type { MarkCompletion, MarkEvidence } from './schema';
export { registerAgendaSource } from './registry';
export { agendaItems } from './read';
export type { AgendaItemView, AgendaQuery, AgendaView, ResponsibleView, SourceReport } from './read';
export { organizationItems, removeOrganizationItem, saveOrganizationItem } from './organization-items';
export type { OrganizationItemInput, OrganizationItemView } from './organization-items';
export { responsibilities, responsibilityFor, setResponsibility } from './responsibility';
export type { ResponsibilitiesView, ResponsibilityInput, ResponsibilityRow } from './responsibility';
export { markItem } from './mark-item';
export type { MarkItemInput } from './mark-item';
export { unmarkItem } from './marks';
export type { MarkView } from './marks';
export { allFamilies } from './families';
export { digestType, statutoryOverdueType } from './notices';
export { digestWork } from './work';
export { AGENDA_PAGE, agendaItemKind, agendaMarkKind, agendaOrganizationItemKind, agendaResponsibilityKind } from './kinds';
export { registerAgenda } from './registration';
export * as agendaInputs from './inputs';
