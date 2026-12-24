import { createHash } from 'node:crypto';
import { buildForm as buildFormWithHash } from './domain/definition';

/** Build the form with the SHA-256 key used for its stored questionnaire. */
export function buildForm(input: Parameters<typeof buildFormWithHash>[0]) {
  return buildFormWithHash(input, text => createHash('sha256').update(text).digest('hex'));
}
