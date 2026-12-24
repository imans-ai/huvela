import { type IdentifierPort, identifierPort, implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

const MAX_LENGTH = 64;

/** Without a pack, a tax identifier is opaque text: trimmed, never empty, at most 64 characters. */
const identifiers: IdentifierPort = {
  kinds: [{ code: 'tax_id', uses: ['legal_entity', 'establishment', 'person'], labelKey: 'huvela.country.identifiers.tax_id' }],
  validate(kind, raw) {
    if (kind !== 'tax_id') return { valid: false, kind, reason: 'unknown_kind' };
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_LENGTH) return { valid: false, kind, reason: 'format' };
    return { valid: true, kind, value, formatted: value, checkDigits: false };
  },
};

/** Opaque text only: nothing is checked against the country's rules. */
export const genericIdentifiers = implementPort(generic, identifierPort, identifiers, {
  level: 'partial',
  notes: ['huvela.country.notes.generic_identifiers'],
});
