/**
 * The `br` pack's fields in a Person's field groups (`pack_data`): versioned schemas with their
 * checks and the upgrade of an older stored part. Pure.
 *
 * - Civil identity, version 1: the municipality of birth as its seven-digit IBGE code (S-2200
 *   `nascimento` carries the country; the municipality code is what Brazilian registers use).
 * - Address, version 2: the eight-digit CEP, the seven-digit IBGE municipality code and the state
 *   (UF), as S-2200 `endereco/brasil` asks (`cep`, `codMunic`, `uf`). Version 1 kept the CEP as it
 *   was typed and had no state; `upgrade` keeps only its digits.
 *
 * Every field is optional here: which ones a filing needs is said by the required person fields of
 * the identity port, not by the shape of the part.
 */

export interface FieldIssue {
  readonly field: string;
  readonly labelKey: string;
}

/** The states and the Federal District, as S-2200 `uf` lists them. */
export const UF_CODES = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'] as const;

const MUNICIPALITY = /^\d{7}$/;
const CEP = /^\d{8}$/;
const ERRORS = 'huvela.pack.br.people.errors';

type Check = (value: unknown) => boolean;

function checkPart(data: Readonly<Record<string, unknown>>, fields: Readonly<Record<string, Check>>): FieldIssue[] {
  const issues: FieldIssue[] = [];
  for (const [field, value] of Object.entries(data)) {
    const check = fields[field];
    if (!check) issues.push({ field, labelKey: `${ERRORS}.field_unknown` });
    else if (value !== null && value !== undefined && !check(value)) issues.push({ field, labelKey: `${ERRORS}.${field}_invalid` });
  }
  return issues;
}

const text = (pattern: RegExp): Check => value => typeof value === 'string' && pattern.test(value);

export const CIVIL_IDENTITY_VERSION = 1;
const CIVIL_IDENTITY_FIELDS: Readonly<Record<string, Check>> = { birthMunicipality: text(MUNICIPALITY) };

export function checkCivilIdentity(data: Readonly<Record<string, unknown>>): FieldIssue[] {
  return checkPart(data, CIVIL_IDENTITY_FIELDS);
}

export const ADDRESS_VERSION = 2;
const ADDRESS_FIELDS: Readonly<Record<string, Check>> = {
  cep: text(CEP),
  municipality: text(MUNICIPALITY),
  uf: value => typeof value === 'string' && (UF_CODES as readonly string[]).includes(value),
};

export function checkAddress(data: Readonly<Record<string, unknown>>): FieldIssue[] {
  return checkPart(data, ADDRESS_FIELDS);
}

/** Turns a stored address part of an older version into the current shape. */
export function upgradeAddress(fromVersion: number, data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  if (fromVersion >= ADDRESS_VERSION) return { ...data };
  const upgraded: Record<string, unknown> = { ...data };
  if (typeof data.cep === 'string') upgraded.cep = data.cep.replace(/\D/g, '');
  return upgraded;
}
