/**
 * Operation group `definitions` of the `obligations` area, client side, re-exported by the area's
 * client entry (`app/areas/obligations/index.ts`). Never imports `server/`; the response types in
 * `./types` mirror the routes under `/api/huvela/ui/obligations/settings/`.
 *
 * - Reads: `useDefinitions(legalEntityId)`, `useFilers(legalEntityId)`.
 * - Changes: `useSettingsCommands(definitionId)` (who files, the Organization's definitions, starting
 *   the register); the forms `FilerForm` and `DefinitionForm`.
 * - Words: `definitionName`, `triggerText`, `ruleText`.
 */
export { newIdempotencyKey, useDefinitions, useFilers, useSettingsCommands } from './queries';
export { ANCHORS, COMPLETIONS, FILERS, ORGANIZATION_TRIGGERS, anchorsFor, definitionName, ruleText, triggerText } from './types';
export type { Anchor, DeadlineRule, DefinitionTrigger, DefinitionView, DefinitionsView, Filer, FilerRow, FilersView, OrganizationTrigger } from './types';
export { default as DefinitionForm } from './DefinitionForm.vue';
export { default as FilerForm } from './FilerForm.vue';
