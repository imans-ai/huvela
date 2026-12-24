/**
 * The responses of the `identity/persons` routes, as the screens read them (client code never
 * imports server types, ADR 0010), and the pure helpers the screens share. No Nuxt, no Vue runtime.
 */

export type DataClass = 'directory' | 'employment' | 'personal_identity' | 'compensation' | 'payroll_financial' | 'time' | 'performance'
  | 'recruitment' | 'disciplinary' | 'health_occupational' | 'health_clinical' | 'protected' | 'whistleblowing_identity';

export interface RecordBadge {
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly color: 'neutral' | 'info' | 'success' | 'warning' | 'error';
}

export interface PersonHeader {
  readonly id: string;
  readonly displayName: string;
  readonly formalName: string | null;
  readonly initials: string;
  readonly personCode: string | null;
  readonly createdAt: string;
  readonly version: number;
  readonly mergedIntoId: string | null;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly badges: readonly RecordBadge[];
}

/** `GET /api/huvela/ui/people/persons/[personId]`: the Person Record frame. */
export interface PersonRecord {
  readonly person: PersonHeader;
  readonly tabs: readonly string[];
  readonly self: boolean;
  readonly classes: readonly DataClass[];
}

export interface PeopleListRow {
  readonly id: string;
  readonly displayName: string;
  readonly formalName: string | null;
  readonly initials: string;
  readonly personCode: string | null;
  readonly createdAt: string;
  readonly columns: Readonly<Record<string, unknown>>;
}

/** `GET /api/huvela/ui/people/persons`. */
export interface PeopleList {
  readonly items: readonly PeopleListRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export const SEX_IN_DOCUMENTS = ['female', 'male', 'unspecified'] as const;
export type SexInDocuments = (typeof SEX_IN_DOCUMENTS)[number];

/** One civil identity row; any field may be absent when the viewer may not read it. */
export interface CivilIdentityEntry {
  readonly rowId: string;
  readonly from: string;
  readonly to: string | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly legalName?: string;
  readonly givenNames?: string | null;
  readonly familyNames?: string | null;
  readonly socialName?: string | null;
  readonly socialGivenNames?: string | null;
  readonly socialFamilyNames?: string | null;
  readonly sex?: SexInDocuments | null;
  readonly maritalStatus?: string | null;
  readonly nationalities?: readonly string[];
  readonly educationLevel?: string | null;
  readonly birthDate?: string | null;
  readonly birthPlace?: string | null;
  readonly birthCountry?: string | null;
  readonly parentNames?: readonly string[];
  readonly shortName?: string;
  readonly formalName?: string;
  readonly sortName?: string;
}

/** `GET /api/huvela/ui/people/persons/[personId]/civil-identity`. */
export interface CivilIdentity {
  readonly personId: string;
  readonly on: string;
  readonly version: number;
  readonly current: CivilIdentityEntry | { readonly state: 'unknown'; readonly knownFrom: string | null };
  readonly history: readonly CivilIdentityEntry[];
  readonly superseded: readonly CivilIdentityEntry[];
  readonly hidden: readonly string[];
}

export const isKnown = (current: CivilIdentity['current']): current is CivilIdentityEntry => !('state' in current);

export const IDENTIFIER_SOURCES = ['hr', 'self', 'document', 'import', 'registry'] as const;
export type IdentifierSource = (typeof IDENTIFIER_SOURCES)[number];

export interface Identifier {
  readonly id: string;
  readonly personId: string;
  readonly scheme: string;
  readonly schemeLabelKey: string;
  readonly issuingCountry: string;
  readonly pack: string;
  readonly value?: string;
  readonly formatted?: string;
  readonly unique: boolean;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  readonly validity: 'valid' | 'not_yet' | 'ended';
  readonly verifiedAt: string | null;
  readonly source: IdentifierSource;
  readonly correctedAt: string | null;
  readonly replacedById: string | null;
  readonly version: number;
}

/** `GET /api/huvela/ui/people/persons/[personId]/identifiers`. */
export interface Identifiers {
  readonly personId: string;
  readonly on: string;
  readonly items: readonly Identifier[];
  readonly hidden: readonly string[];
}

export interface Scheme {
  readonly code: string;
  readonly labelKey: string;
  readonly unique: boolean;
  readonly primary: boolean;
}

/** `GET /api/huvela/ui/people/schemes`. */
export interface Schemes {
  readonly country: string | null;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly organizationChoosesPrimary: boolean;
  readonly schemes: readonly Scheme[];
}

export interface DuplicateCandidate {
  readonly personId: string;
  readonly everydayName: string;
  readonly birthDate: string | null;
  readonly reasons: readonly ('name_and_birth_date' | 'email' | 'phone')[];
  readonly score: number;
}

export interface PeopleSetting {
  readonly key: string;
  readonly labelKey: string;
  readonly value: unknown;
  readonly version: number;
}

export type NamePurpose = 'everyday' | 'formal' | 'sort' | 'initials';

/** The tab ids this group contributes to the Person Record. */
export const OVERVIEW_TAB = 'identity-persons.overview';
export const PERSONAL_TAB = 'identity-persons.personal';

/** A query-string value for the list's filters: a JSON object of the non-empty values, or nothing. */
export function filtersParam(filters: Readonly<Record<string, string>>): string | undefined {
  const given = Object.entries(filters).filter(([, value]) => value !== '');
  return given.length > 0 ? JSON.stringify(Object.fromEntries(given)) : undefined;
}

/** The name of a country in the reader's language, or its code. */
export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  }
  catch {
    return code;
  }
}

/** Whether a refusal named some of a form's fields, so the form marks them; otherwise the strip shows it. */
export function placeFailure(fields: readonly string[], formFields: readonly string[]): { fields: string[]; strip: boolean } {
  const known = fields.filter(field => formFields.includes(field) || formFields.includes(field.split('.')[0]!));
  return { fields: known.map(field => (formFields.includes(field) ? field : field.split('.')[0]!)), strip: known.length === 0 };
}
