/**
 * Operation group `templates` of the `performance` area, client side, re-exported by the area's
 * client entry (`app/areas/performance/index.ts`). Never imports `server/`; the wire types mirror
 * its routes (`types.ts`).
 *
 * - Reads: `useTemplates`, `useTemplate(templateId)`, `useFormPreview(templateId, relation)`,
 *   `useRatingScales`.
 * - Commands: `useTemplateCommands(templateId)` (create, change, publish, publish a Rating Scale).
 * - Components: `NewTemplateForm` (a draft from a shipped preset), `RatingScaleForm`, `FormPreview`.
 * - Review Programmes: `useProgrammes`, `useProgrammeOptions`, `useProgrammeCommands` (create,
 *   change, move to a state) and `ProgrammeForm`.
 * - Pure: `presetDefinition` and `PRESETS`.
 */
export { PRESETS, presetDefinition } from './presets';
export type { Preset, PresetCopy } from './presets';
export { useFormPreview, useProgrammeCommands, useProgrammeOptions, useProgrammes, useRatingScales, useTemplate, useTemplateCommands, useTemplates } from './queries';
export type { RatingScaleBody, TemplateDraftBody } from './queries';
export { PROGRAMME_STATES, STAGE_OFFSETS, TEMPLATE_STATES } from './types';
export type {
  ProgrammeBody, ProgrammeOptions, ProgrammePredicate, ProgrammePresetView, ProgrammeRule, ProgrammeState, ProgrammeView, RatingScaleView, StageOffset, StageOffsets,
  TemplateDefinition, TemplateRowView, TemplateState, TemplateVersionView, TemplateView,
} from './types';
export { default as NewTemplateForm } from './NewTemplateForm.vue';
export { default as RatingScaleForm } from './RatingScaleForm.vue';
export { default as FormPreview } from './FormPreview.vue';
export { default as ProgrammeForm } from './ProgrammeForm.vue';
