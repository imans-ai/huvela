/**
 * Client entry point of the `custom-fields` kernel module: Custom Fields. Never imports `server/`
 * (ADR 0010); the response types in `./types` mirror the routes under
 * `/api/huvela/ui/custom-fields/`.
 *
 * - The field renderer: `CustomFieldsPanel` (`entity`, `recordId`, `on?`) shows a record's fields
 *   with their values as the viewer may see them, and edits one in a slideover when the viewer
 *   holds the entity's write capability. A Person Record tab or any other screen drops it in.
 * - Settings: `useCustomFields`, `useArchiveCustomField`, and `CustomFieldForm` (define a field;
 *   relabel it and add or retire options).
 * - Reads and changes for other screens: `useCustomFieldValues`, `useSetCustomFieldValue`.
 */
export {
  useArchiveCustomField, useChangeCustomField, useCreateCustomField, useCustomFieldValues, useCustomFields, useSetCustomFieldValue,
} from './queries';
export { FIELD_TYPES, LABEL_LOCALES, fieldRows, labelOf, valueText } from './types';
export type { CustomField, CustomFieldEntity, CustomFieldValues, CustomFields, FieldOption, FieldReading, FieldRow, FieldType, FieldValue, ValueEntry } from './types';
export { default as CustomFieldForm } from './CustomFieldForm.vue';
export { default as CustomFieldsPanel } from './CustomFieldsPanel.vue';
