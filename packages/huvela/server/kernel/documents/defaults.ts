/**
 * The `documents` kernel module's reference defaults: starter items of the document-type Catalog,
 * insert-only and never overwriting the Organization's edits. `policy` is the type of a Policy
 * Document's text; `generated_letter` the default type of a template's output; `signed_copy` a
 * scanned, hand-signed copy recorded on someone's behalf; `intranet_attachment` and `library_item`
 * the intranet's files, which hold `internal_content` only; `sick_note` the medical certificate of
 * an absence, always `health_clinical`. Identity papers and the statutory set are the people area's
 * and the packs'.
 */
import { catalogStarterItems } from '../catalog';
import { defineDefaults } from '../seeding';
import { documentType } from './kinds';

const STARTER_TYPES = [
  'employment_contract',
  'contract_amendment',
  'proof_of_address',
  'education_certificate',
  'training_certificate',
  'medical_certificate',
  'sick_note',
  'profile_photo',
  'policy',
  'generated_letter',
  'signed_copy',
  'intranet_attachment',
  'library_item',
  'other',
] as const;

export const defaults = defineDefaults(catalogStarterItems(documentType, STARTER_TYPES.map(code => ({ code, labelKey: `huvela.documents.types.${code}` }))));
