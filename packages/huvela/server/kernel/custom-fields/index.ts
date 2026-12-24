/**
 * Server entry point of the `custom-fields` kernel module: Custom Fields, the attributes an
 * Organization adds to the kinds of record areas register (ADR 0009).
 *
 * The module's only public surface (ADR 0010).
 *
 * - Registering: an area declares an Extensible Entity with `defineCustomFieldEntity({ key,
 *   labelKey, capabilities, anchors })` (how a record is found, whom it is about, which capabilities
 *   read, change and export its data) and registers it from its composition file.
 * - Defining (Settings): `listCustomFields`, `createCustomField` (key, type, Data Class, labels,
 *   effective dating, options or Catalog Kind), `changeCustomField` (labels, options added or
 *   retired), `archiveCustomField`.
 * - Values: `customFieldValues(ctx, { entity, recordIds, on?, purpose? })`,
 *   `setCustomFieldValue(ctx, { entity, recordId, field, value, from?, correction?, reason? })`,
 *   and `customFieldFilter(ctx, { entity, field, equals, column })` for an area's list query.
 *
 * Hidden: typing and validation of the eight types (references checked against the people port and
 * the Catalog); effective dating through the Timeline module (a value that is not effective-dated is
 * one row, overwritten with its history kept); the access projection by the field's Data Class for
 * reads, filters and exports, and the write check before every value; archiving instead of deleting.
 * Never exposed: deleting a field or its values, changing a field's type, class or dating, schema
 * changes at run time.
 */
export { CUSTOM_FIELD_TYPES } from './schema';
export type { CustomFieldOption, CustomFieldType } from './schema';
export type { FieldType, FieldValue } from './domain/values';
export { customFieldEntities, customFieldEntity, defineCustomFieldEntity, registerCustomFieldEntity, relationshipEntity } from './entities';
export type { CustomFieldEntity, RecordAnchors } from './entities';
export { archiveCustomField, changeCustomField, createCustomField, customFieldKind, listCustomFields } from './fields';
export type { CustomFieldEntityView, CustomFieldInput, CustomFieldView, CustomFieldsView, OptionInput } from './fields';
export { customFieldFilter, customFieldValueKind, customFieldValues, setCustomFieldValue } from './values';
export type { CustomFieldRecordValues, CustomFieldValueEntry, CustomFieldValuesView, FilterInput, SetValueInput, ValuesInput } from './values';
export { registerCustomFields } from './registration';
export * as customFieldsInputs from './inputs';
