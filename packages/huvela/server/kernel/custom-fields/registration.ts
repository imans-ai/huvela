/**
 * What the custom-fields module registers at boot, called from its composition file: the subject
 * kinds of a field and of a value's Timeline. The example Extensible Entity `people.relationship`
 * is registered by the people area, which took it over under the same key. A merge of two Persons
 * leaves its Timeline values as they were.
 */
import { subjectKinds } from '../ids';
import { registerMergeRepoint } from '../people-port';
import { customFieldKind } from './fields';
import { customFieldsMergeRepoint } from './merge';
import { customFieldValueKind } from './values';

export function registerCustomFields(): void {
  subjectKinds.register(customFieldKind, 'custom-fields');
  subjectKinds.register(customFieldValueKind, 'custom-fields');
  registerMergeRepoint(customFieldsMergeRepoint);
}
