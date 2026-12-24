/**
 * The personal data the `custom-fields` kernel module holds, as Processing Registry declarations.
 * Read by the composition root.
 *
 * A Custom Field value is personal data of the Person its record is about, of whatever Data Class
 * its field carries (the Organization chooses it when it defines the field, so any class may
 * appear). The purpose is the one the Organization records the field for, within the
 * administration of the employment relationship; the default basis is the contract, mapped to its
 * article by the Country Pack (LGPD art. 7º, V).
 * Values are kept, with their history, as long as the record they describe. The export handler
 * lists every value about the Person with its field and class; erasure goes through the privacy
 * module's disposal path with the record that owns the values.
 */
import { DATA_CLASSES, type ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { customField, customFieldValue } from './schema';
import { exportValuesOf } from './values';

export const privacy = [
  {
    activity: 'custom-fields.value',
    purposeKey: 'huvela.custom_fields.privacy.value',
    dataClasses: DATA_CLASSES,
    tables: [customField, customFieldValue],
    legalBasis: 'contract',
    retention: 'custom-fields.value',
    export: exportValuesOf,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
