import { type IdentifierPort, identifierPort, implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';
import { BR_IDENTIFIER_KINDS, type BrIdentifierKind, checkBrIdentifier } from './domain/identifiers';

const isBrKind = (kind: string): kind is BrIdentifierKind => (BR_IDENTIFIER_KINDS as readonly string[]).includes(kind);

/**
 * Brazilian identifiers (ADR 0004): an employer registers with a CNPJ, or with the CPF of an
 * individual employer; an establishment with a CNPJ, a CAEPF or a CNO (the eSocial's `tpInsc` 1 to
 * 4); a person with a CPF.
 */
const identifiers: IdentifierPort = {
  kinds: [
    { code: 'cnpj', uses: ['legal_entity', 'establishment'], labelKey: 'huvela.pack.br.identifiers.cnpj' },
    { code: 'cpf', uses: ['person', 'legal_entity'], labelKey: 'huvela.pack.br.identifiers.cpf' },
    { code: 'caepf', uses: ['establishment'], labelKey: 'huvela.pack.br.identifiers.caepf' },
    { code: 'cno', uses: ['establishment'], labelKey: 'huvela.pack.br.identifiers.cno' },
  ],
  validate(kind, raw) {
    if (!isBrKind(kind)) return { valid: false, kind, reason: 'unknown_kind' };
    return { kind, ...checkBrIdentifier(kind, raw) };
  },
};

/** The identifier port in Brazil, for every fact date. The CNO is checked for its layout only. */
export const brIdentifiers = implementPort(br, identifierPort, identifiers, {
  notes: ['huvela.pack.br.notes.cno_layout_only'],
});
