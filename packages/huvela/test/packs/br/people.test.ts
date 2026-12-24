/**
 * Golden cases of the `br` pack's people part, each citing the official source it comes from. The
 * numbers are fictional; none belongs to a real person.
 */
import { describe, expect, it } from 'vitest';
import { readDataset } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { RELATIONSHIP_KINDS } from '../../../server/areas/people/ports';
import { brAdmissionTypes } from '../../../server/packs/br/people/datasets/admission-types';
import { brDeclarationCodes } from '../../../server/packs/br/people/datasets/declaration-codes';
import { brDependantRelations } from '../../../server/packs/br/people/datasets/dependant-relations';
import { brTerminationMotives } from '../../../server/packs/br/people/datasets/termination-motives';
import { brWorkerCategories } from '../../../server/packs/br/people/datasets/worker-categories';
import { brPeopleIdentity } from '../../../server/packs/br/people/identity';
import { brPeopleRelationship } from '../../../server/packs/br/people/relationship';
import { CATEGORY_KINDS, DEFAULT_CATEGORIES, kindOfCategory } from '../../../server/packs/br/people/domain/categories';
import { CHAIN_CODES } from '../../../server/packs/br/people/domain/chains';
import { RACE_NOT_INFORMED, raceCode } from '../../../server/packs/br/people/domain/declarations';
import { checkPersonIdentifier, pisDigit } from '../../../server/packs/br/people/domain/identifiers';
import { ADDRESS_VERSION, checkAddress, checkCivilIdentity, upgradeAddress } from '../../../server/packs/br/people/domain/pack-data';

const day = (text: string) => LocalDate.parse(text);
const VERSION = 'S-1.3-2026-10-20';
const table01 = brWorkerCategories.dataset.versions[0]!.content;
const identity = brPeopleIdentity.implementation;
const relationship = brPeopleRelationship.implementation;

describe('CPF, the primary and unique scheme', () => {
  // Rule: Receita Federal module-11 check digits, the same rule as the `country` sub-folder.
  it('accepts a valid CPF formatted and unformatted, storing the eleven digits', () => {
    expect(checkPersonIdentifier('cpf', '529.982.247-25')).toEqual({ valid: true, value: '52998224725', formatted: '529.982.247-25', checkDigits: true });
    expect(checkPersonIdentifier('cpf', '52998224725')).toMatchObject({ valid: true, value: '52998224725' });
  });

  it('refuses wrong check digits and eleven repeated digits', () => {
    expect(checkPersonIdentifier('cpf', '529.982.247-24')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkPersonIdentifier('cpf', '111.111.111-11')).toEqual({ valid: false, reason: 'format' });
  });

  it('is the only primary and the only unique scheme, and the Organization does not choose another', () => {
    expect(identity.schemes.filter(scheme => scheme.primary).map(scheme => scheme.code)).toEqual(['cpf']);
    expect(identity.schemes.filter(scheme => scheme.unique).map(scheme => scheme.code)).toEqual(['cpf']);
    expect(identity.organizationChoosesPrimary).toBe(false);
    expect(identity.validateIdentifier('cpf', '529.982.247-25', day('2026-11-14'))).toMatchObject({ valid: true, value: '52998224725' });
  });
});

describe('PIS/PASEP (NIS, NIT)', () => {
  // Source: ANS, "Algoritmos – Aplicativo de carga SIB-XML" (gov.br, 2019), item 7 PIS/PASEP:
  // weights 2 to 9 from the right, eleven minus the sum modulo 11, 0 for 10 and 11.
  it('computes the check digit and accepts a valid number', () => {
    expect(pisDigit('1203456789')).toBe(9);
    expect(pisDigit('1700000000')).toBe(5);
    expect(checkPersonIdentifier('pis', '120.34567.89-9')).toEqual({ valid: true, value: '12034567899', formatted: '120.34567.89-9', checkDigits: true });
  });

  it('refuses a wrong check digit, a wrong length and repeated digits', () => {
    expect(checkPersonIdentifier('pis', '12034567898')).toEqual({ valid: false, reason: 'check_digits' });
    expect(checkPersonIdentifier('pis', '1203456789')).toEqual({ valid: false, reason: 'format' });
    expect(checkPersonIdentifier('pis', '00000000000')).toEqual({ valid: false, reason: 'format' });
  });

  it('checks the other documents for their layout only, and refuses a scheme the pack does not have', () => {
    expect(checkPersonIdentifier('rg', '12.345.678-x')).toEqual({ valid: true, value: '12345678X', formatted: '12345678X', checkDigits: false });
    expect(checkPersonIdentifier('cnh', '1234567890')).toEqual({ valid: false, reason: 'format' });
    expect(checkPersonIdentifier('tax_id', '123')).toEqual({ valid: false, reason: 'unknown_scheme' });
  });
});

describe('Tabela 01 as Worker Categories', () => {
  // Source: eSocial S-1.3, Anexo I Tabela 01 and REGRA_COMPATIB_CATEG_EVENTO (dataset version S-1.3-2026-10-20).
  it('maps every category of the shipped table to exactly one kind, employees exactly the S-2200 ones', () => {
    expect(table01.rows.map(row => row.code).sort()).toEqual(Object.keys(CATEGORY_KINDS).sort());
    for (const row of table01.rows) expect(RELATIONSHIP_KINDS).toContain(kindOfCategory(row.code));
    expect(table01.rows.filter(row => kindOfCategory(row.code) === 'employee').map(row => row.code)).toEqual([...table01.admissionEvents['S-2200']]);
    expect([...table01.admissionEvents['S-2200'], ...table01.admissionEvents['S-2300']].sort()).toEqual(table01.rows.map(row => row.code).sort());
  });

  it('places the categories with a settled kind: apprentice, intern, statutory director, autonomous and temporary', () => {
    // eSocial Tabela 01 and REGRA_COMPATIB_CATEG_EVENTO.
    expect(kindOfCategory('103')).toBe('employee');
    expect(kindOfCategory('901')).toBe('intern');
    expect(kindOfCategory('721')).toBe('officer');
    expect(kindOfCategory('722')).toBe('officer');
    expect(kindOfCategory('701')).toBe('contractor');
    expect(kindOfCategory('106')).toBe('employee');
    expect(kindOfCategory('104')).toBe('employee');
    expect(kindOfCategory('111')).toBe('employee');
    expect(kindOfCategory('999')).toBeNull();
  });

  it('offers each category with its table version and dates, and exactly one default per kind', () => {
    const apprentice = relationship.categories.find(category => category.code === '103')!;
    expect(apprentice).toMatchObject({ kind: 'employee', tableVersion: VERSION, requiredFields: ['plannedEnd', 'externalPartyId'], narrows: { mayManage: false }, default: false });
    expect(relationship.categories.find(category => category.code === '107')).toMatchObject({ validFrom: '2020-01-01', validTo: '2022-12-31' });
    for (const kind of RELATIONSHIP_KINDS) {
      expect(relationship.categories.filter(category => category.kind === kind && category.default).map(category => category.code)).toEqual([DEFAULT_CATEGORIES[kind]]);
    }
  });

  it('numbers employees only, and limits the terms the law states', () => {
    // CLT arts. 443, 445 and 451; Lei 11.788/2008 art. 11; Lei 6.019/1974.
    expect(relationship.numbering).toEqual({ employee: 'series', intern: 'none', officer: 'none', contractor: 'none', external_worker: 'none' });
    const rule = (subtype: string | null) => relationship.contractTypes.find(item => item.type === 'fixed_term' && item.subtype === subtype && item.kinds.includes(subtype === 'internship' ? 'intern' : 'employee'));
    expect(rule('trial')).toMatchObject({ maxDuration: { days: 90 }, maxExtensions: 1, convertsTo: 'indefinite' });
    expect(rule(null)).toMatchObject({ maxDuration: { months: 24 }, maxExtensions: 1, convertsTo: 'indefinite' });
    expect(rule('apprenticeship')).toMatchObject({ maxDuration: { months: 24 }, maxExtensions: 0 });
    expect(rule('internship')).toMatchObject({ maxDuration: { months: 24 } });
    expect(rule('temporary')).toMatchObject({ maxDuration: { days: 270 } });
    expect(relationship.contractTypes.filter(item => item.kinds.includes('intern')).map(item => item.subtype)).toEqual(['internship']);
  });
});

describe('Tabela 07, Tabela 19 and the chain codes', () => {
  it('loads Tabela 07 and offers the relations still in force', () => {
    // Source: eSocial S-1.3, Anexo I Tabela 07.
    expect(brDependantRelations.dataset.versions[0]!.content.rows).toHaveLength(11);
    expect(identity.dependantRelations.map(relation => relation.code)).toEqual(['01', '02', '03', '06', '09', '10', '11', '12', '99']);
  });

  it('pairs the group transfer and the succession with codes of the admission types and of Tabela 19', () => {
    // Source: eSocial S-1.3, S-2200 tpAdmissao and Tabela 19.
    const admissions = brAdmissionTypes.dataset.versions[0]!.content.rows;
    const motives = brTerminationMotives.dataset.versions[0]!.content.rows;
    expect(CHAIN_CODES.group_transfer).toEqual({ admissionType: '2', terminationMotive: '11' });
    expect(CHAIN_CODES.succession).toEqual({ admissionType: '4', terminationMotive: '13' });
    for (const codes of Object.values(CHAIN_CODES)) {
      expect(admissions.some(row => row.code === codes.admissionType)).toBe(true);
      expect(motives.some(row => row.code === codes.terminationMotive && row.validTo === null)).toBe(true);
    }
    expect(admissions.find(row => row.code === '2')!.description).toMatch(/^Transferência de empresa do mesmo grupo econômico/);
    expect(motives.find(row => row.code === '13')!.description).toMatch(/por motivo de sucessão/);
  });
});

describe('dataset coverage', () => {
  it('answers inside coverage with a pin, and stale_dataset past it', () => {
    const found = readDataset(brWorkerCategories, day('2026-11-14'));
    expect(found).toMatchObject({ status: 'found', pin: { pack: 'br', key: 'people.worker-categories', version: VERSION } });
    expect(readDataset(brWorkerCategories, day('2028-01-01'))).toMatchObject({ status: 'stale_dataset', coverageUntil: '2027-12-31' });
    expect(readDataset(brWorkerCategories, day('2013-12-31'))).toMatchObject({ status: 'unsupported', reason: 'before_first_version' });
    expect(relationship.reviewMovement({ proposal: 'acting_appointment', kind: 'employee', category: '101', from: day('2026-11-14'), to: null }, { legalEntityId: 'x' as never, country: 'BR', relationshipId: 'y' as never, personId: 'z' as never }, day('2026-11-14')))
      .toMatchObject({ statutory: 'partial', used: expect.arrayContaining([expect.objectContaining({ key: 'people.worker-categories' })]) });
  });
});

describe('pack_data', () => {
  it('validates the civil identity and the address parts, field by field', () => {
    expect(checkCivilIdentity({ birthMunicipality: '1302603' })).toEqual([]);
    expect(checkCivilIdentity({ birthMunicipality: '13026' })).toEqual([{ field: 'birthMunicipality', labelKey: 'huvela.pack.br.people.errors.birthMunicipality_invalid' }]);
    expect(checkAddress({ cep: '69075000', municipality: '1302603', uf: 'AM' })).toEqual([]);
    expect(checkAddress({ cep: '69075-000', uf: 'XX', street: 'Rua' }).map(issue => issue.field)).toEqual(['cep', 'uf', 'street']);
  });

  it('upgrades an address written with version 1 to the current version', () => {
    expect(ADDRESS_VERSION).toBe(2);
    const upgraded = upgradeAddress(1, { cep: '69075-000', municipality: '1302603' });
    expect(upgraded).toEqual({ cep: '69075000', municipality: '1302603' });
    expect(checkAddress(upgraded)).toEqual([]);
    expect(identity.packData.find(schema => schema.group === 'address')!.upgrade(1, { cep: '01310-100' })).toEqual({ cep: '01310100' });
  });
});

describe('Statutory Declarations', () => {
  // Source: eSocial S-1.3, S-2200 racaCor (values and validation) and infoDeficiencia.
  it('records "prefer not to say" as the official "not informed" code, flagged where the layout refuses it', () => {
    expect(brDeclarationCodes.dataset.versions[0]!.content.racaCor.values.find(value => value.code === RACE_NOT_INFORMED)!.description).toBe('Não informado');
    expect(identity.declarationFields.find(field => field.code === 'racaCor')).toMatchObject({ declinedCode: '6' });
    expect(raceCode({ declined: true }, '2020-03-01')).toEqual({ code: '6', filingRefused: false });
    expect(raceCode({ declined: true }, '2024-04-22')).toEqual({ code: '6', filingRefused: true });
    expect(raceCode({ declined: false, code: '3' }, '2025-01-10')).toEqual({ code: '3', filingRefused: false });
  });

  it('declares the disability group as yes or no fields', () => {
    expect(identity.declarationFields.map(field => field.code)).toEqual(['racaCor', 'defFisica', 'defVisual', 'defAuditiva', 'defMental', 'defIntelectual', 'reabReadap']);
    expect(identity.declarationFields.find(field => field.code === 'defVisual')!.codes.map(code => code.code)).toEqual(['S', 'N']);
  });
});

describe('the legal name', () => {
  const names = { legalName: 'Ana Maria Souza Lopes', givenNames: 'Ana Maria', familyNames: 'Souza Lopes', socialName: null };

  it('renders the civil name, with the social name beside it when there is one', () => {
    expect(identity.renderName(names, 'legal', day('2026-11-14'))).toEqual({ name: 'Ana Maria Souza Lopes', socialName: null, used: [] });
    expect(identity.renderName({ ...names, socialName: 'Davi Souza Lopes' }, 'legal', day('2026-11-14'))).toEqual({ name: 'Ana Maria Souza Lopes', socialName: 'Davi Souza Lopes', used: [] });
  });
});
