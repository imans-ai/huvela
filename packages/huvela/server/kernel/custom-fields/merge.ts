/**
 * What a merge of two Persons does to the Person ids the custom-fields module stores: nothing. A
 * value is a Timeline row, never rewritten; its anchor and a Person-typed value stay as recorded
 * and resolve through the absorbed Person's tombstone.
 */
import type { MergeRepoint } from '../people-port';
import { customFieldValue } from './schema';

export const customFieldsMergeRepoint: MergeRepoint = {
  module: 'custom-fields',
  keeps: [customFieldValue.personId, customFieldValue.valuePersonId],
  repoint: async () => {},
};
