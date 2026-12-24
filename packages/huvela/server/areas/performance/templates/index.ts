/**
 * Operation group `templates` of the `performance` area, server side (ADR 0100, ADR 0102; build
 * order item 2): Review Templates with `questions`, `competencies` and `overall` sections over the
 * `self` and `manager` Relations, and Rating Scales. Re-exported by the area's entry point.
 *
 * Commands `publishRatingScale`, `saveTemplateDraft`, `publishTemplate`; queries `ratingScales`,
 * `templates`, `template`, `previewForm`. Review Programmes: commands `saveProgramme`,
 * `setProgrammeState`; queries `programmes`, `programme`, `programmeOptions` (anchors, the packs'
 * presets, templates). The Host Permissions and subject kinds of the area's spine are declared here
 * too, so the `cycles` and `reviews` groups and the routes share them.
 */
export {
  PERFORMANCE_CONFIGURE, PERFORMANCE_MANAGE, PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW, REVIEWING_MANAGER_RULE, cycleKind, programmeKind, raterKind, ratingScaleKind,
  reviewKind, templateKind,
} from './common';
export type { LocalizedText } from './common';
export { DEFAULT_MIN_COVERAGE, INSTRUMENTS, ITEM_KINDS, RELATIONS, RELEASE_MODES } from './domain/definition';
export type {
  FormItem, FormPoint, FormSection, FormView, Instrument, ItemKind, Relation, ReleaseMode, SectionDefinition, TemplateDefinition,
} from './domain/definition';
export type { RatingLabel, RatingLabelInput } from './domain/scale';
export { TEMPLATE_STATES } from './schema';
export type { TemplateState } from './schema';
export { previewForm, publishRatingScale, publishTemplate, ratingScaleOf, ratingScales, saveTemplateDraft, template, templates } from './templates';
export type {
  PublishRatingScaleInput, RatingScaleView, SaveTemplateDraftInput, TemplateRowView, TemplateVersionView, TemplateView,
} from './templates';
export { MAX_OFFSET, PROGRAMME_STATES, STAGE_OFFSETS, canMove, offsetsProblem } from './domain/programme';
export type { OffsetsProblem, ProgrammeAnchor, ProgrammeEligibility, ProgrammeState, StageOffset, StageOffsets } from './domain/programme';
export { programme, programmeOptions, programmes, saveProgramme, setProgrammeState } from './programmes';
export type { ProgrammeOptions, ProgrammeRuleInput, ProgrammeView, SaveProgrammeInput } from './programmes';
export type { OfferedPreset } from './presets';
export * as templatesInputs from './inputs';
export { potentialScaleKind, publishMatrix, publishPotentialScale, talentDefinitions, talentInputs, talentMatrixKind } from './talent';
