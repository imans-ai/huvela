/**
 * The `br` Country Pack's implementation of the `people.identity` port (ADR 0014 item 2).
 * Registered from the `people` area's `identity/persons` composition part.
 *
 * - **Schemes.** The CPF is the primary scheme, unique per Organization, with its check digits;
 *   the PIS/PASEP (NIS, NIT) has its check digit; the RG, the CNH, the RNM and the passport are
 *   checked for their layout. Only the CPF is unique.
 * - **`pack_data`.** Civil identity (municipality of birth) and address (CEP, municipality, state),
 *   versioned, with the upgrade of an older address part.
 * - **Dependant relations.** The rows of eSocial Tabela 07 in force on the table's latest date.
 * - **Statutory Declarations.** Race (`racaCor`, "prefer not to say" recorded as `6`, "Não
 *   informado") and the disability group of S-2200, each a yes or no.
 * - **Required fields.** At a relationship's confirmation: the CPF, and the civil-identity fields
 *   S-2200 and S-2300 (S-1.3) mark as mandatory.
 * - **Legal name.** The civil name, with the social name beside it, as `nmTrab` and `nmSoc`.
 *
 * Not legal advice; the points a specialist must confirm are in `../needs-validation.ts`.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type DeclarationField, type PackDataSchema, type PeopleIdentityPort, peopleIdentityPort } from '../../../areas/people/ports';
import { br } from '../pack';
import { brDeclarationCodes } from './datasets/declaration-codes';
import { brDependantRelations } from './datasets/dependant-relations';
import { RACE_NOT_INFORMED } from './domain/declarations';
import { BR_PERSON_SCHEMES, checkPersonIdentifier } from './domain/identifiers';
import { ADDRESS_VERSION, CIVIL_IDENTITY_VERSION, checkAddress, checkCivilIdentity, upgradeAddress } from './domain/pack-data';
import type { DeclarationCodesContent, DependantRelationsContent } from './domain/tables';

const KEYS = 'huvela.pack.br.people';

/**
 * The declarative parts are built from the latest version of each table: a port's lists are not
 * dated, so a code that a later version ends stays offered until the pack drops it.
 */
function latest<T extends DependantRelationsContent | DeclarationCodesContent>(versions: readonly { readonly content: T }[]): T {
  const last = versions[versions.length - 1];
  if (!last) throw new TypeError('A Statutory Dataset has at least one version');
  return last.content;
}

const relationsTable = latest(brDependantRelations.dataset.versions);
const declarationTable = latest(brDeclarationCodes.dataset.versions);

const civilIdentity: PackDataSchema = {
  group: 'civil_identity',
  version: CIVIL_IDENTITY_VERSION,
  fields: [{ code: 'birthMunicipality', labelKey: `${KEYS}.fields.birth_municipality`, type: 'text' }],
  check: checkCivilIdentity,
  upgrade: (_fromVersion, data) => ({ ...data }),
};

const address: PackDataSchema = {
  group: 'address',
  version: ADDRESS_VERSION,
  fields: [
    { code: 'cep', labelKey: `${KEYS}.fields.cep`, type: 'text' },
    { code: 'municipality', labelKey: `${KEYS}.fields.municipality`, type: 'text' },
    { code: 'uf', labelKey: `${KEYS}.fields.uf`, type: 'text' },
  ],
  check: checkAddress,
  upgrade: upgradeAddress,
};

const YES_NO = declarationTable.infoDeficiencia.values.map(value => ({ code: value.code, labelKey: `${KEYS}.declarations.answer_${value.code}` }));

const declarations: DeclarationField[] = [
  {
    code: 'racaCor',
    labelKey: `${KEYS}.declarations.racaCor`,
    codes: declarationTable.racaCor.values.map(value => ({ code: value.code, labelKey: `${KEYS}.declarations.race_${value.code}` })),
    // needs-validation: br.people.race-not-informed
    declinedCode: RACE_NOT_INFORMED,
  },
  ...declarationTable.infoDeficiencia.fields.map(field => ({ code: field.field, labelKey: `${KEYS}.declarations.${field.field}`, codes: YES_NO, declinedCode: null })),
];

const identity: PeopleIdentityPort = {
  // needs-validation: br.people.pis-rg-sent
  schemes: BR_PERSON_SCHEMES.map(code => ({ code, labelKey: `${KEYS}.schemes.${code}`, unique: code === 'cpf', primary: code === 'cpf' })),
  organizationChoosesPrimary: false,
  packData: [civilIdentity, address],
  dependantRelations: relationsTable.rows.filter(row => row.validTo === null).map(row => ({ code: row.code, labelKey: `${KEYS}.relations.relation_${row.code}` })),
  exclusivePurposes: [],
  declarationFields: declarations,
  requiredFields: [
    { trigger: 'relationship_confirmation', group: 'identifiers', fields: ['cpf'] },
    // needs-validation: br.people.person-fields
    { trigger: 'relationship_confirmation', group: 'civil_identity', fields: ['legalName', 'sex', 'educationLevel', 'birthDate', 'birthCountry', 'nationalities'] },
  ],
  validateIdentifier(scheme, value) {
    const verdict = checkPersonIdentifier(scheme, value);
    if (!verdict.valid) return { valid: false, reason: verdict.reason, used: [] };
    return { ...verdict, used: [] };
  },
  renderName(person) {
    return { name: person.legalName, socialName: person.socialName, used: [] };
  },
};

/**
 * CPF and the other schemes, pack fields, Tabela 07 and the Statutory Declarations. `partial`: the
 * RG, CNH, RNM and passport are checked for their layout only.
 */
export const brPeopleIdentity = implementPort(br, peopleIdentityPort, identity, {
  level: 'partial',
  notes: ['huvela.pack.br.people.notes.identity_layout_only'],
});

/** The people datasets the identity port reads, registered with it. */
export const brIdentityDatasets = [brDependantRelations, brDeclarationCodes];
