/**
 * Client entry point of the `audience` kernel module: the Audience picker and summary other modules
 * put on their pages (ADR 0140). Never imports `server/` (ADR 0010); the types in `./builder`
 * mirror the routes under `/api/huvela/ui/audience/`.
 *
 * - `AudiencePicker` (`v-model` an `AudienceDraft`, from `emptyDraft()` or `draftOf(description)`):
 *   the criteria builder with the live preview. The consumer sends `definitionOf(draft)` to its own
 *   command, which defines the version it stores.
 * - `AudienceSummary` (`:audience` an `AudienceDescription`): one stored version in words.
 * - Reads: `useNamedAudiences`, `useAudienceDescription(version)`, `useAudiencePreview(definition,
 *   { by })`, `useCriterionOptions`.
 *
 * Authoring needs `huvela.audiences.use`. An Audience addresses people and grants nothing.
 */
export {
  CRITERION_KINDS, PREVIEW_DIMENSIONS, criterionComplete, criterionText, definitionOf, draftAddressesAnyone, draftOf, emptyDraft, newCriterion,
  previewRows, toCriterion, toDraft, valueSource,
} from './builder';
export type {
  AudienceDefinition, AudienceDescription, AudienceDraft, AudiencePerson, AudiencePreview, Criterion, CriterionKind, DraftCriterion, NamedAudience,
  OptionLabels, PreviewDimension, ValueSource,
} from './builder';
export { useAudienceDescription, useAudiencePreview, useCriterionOptions, useNamedAudiences } from './queries';
export type { CriterionOptions, PickerOption } from './queries';
export { default as AudiencePicker } from './AudiencePicker.vue';
export { default as AudienceGroups } from './AudienceGroups.vue';
export { default as AudienceSummary } from './AudienceSummary.vue';
