/**
 * The rules of an Acceptance (ADR 0011): its levels, the level a document needs, the statement a
 * person agrees to, the states of a request, and the canonical record whose hash is the
 * Acceptance's place in the Evidence Chain. Pure: the entry point loads the rows, asks here, and
 * writes.
 *
 * - Three levels, ordered: an acknowledgement (the person states they read the text: "ciência"), a
 *   simple electronic signature (the person agrees to it; built in), a qualified signature (through
 *   a Signature Provider a Host supplies). In Brazil, MP 2.200-2/2001 art. 10 § 2 admits signatures
 *   outside ICP-Brasil that the parties accept as valid, and Lei 14.063/2020 arts. 4 and 5 classify
 *   signatures as simple, advanced and qualified (for dealings with public bodies). Not legal
 *   advice. UNVERIFIED:
 *   which document classes are safe with the built-in simple signature needs specialist validation;
 *   the level per type is data.
 * - The level a request needs is the highest of what the requester declared and what the Country
 *   Pack demands for the document type: a pack raises a level, never lowers it.
 * - A request is `pending` until it is `accepted`, `superseded` (a newer version of the text was
 *   issued, so it does not carry over), `withdrawn`, or closed by someone recording on the Person's
 *   behalf that they `refused` to sign or were `unable` to.
 * - An Acceptance recorded on behalf comes from a hand-signed copy that was scanned: its method is
 *   `recorded_on_behalf` and its Host User is the recorder's. A level only a Signature Provider
 *   collects is never recorded from paper.
 * - A bundle (ADR 0156) is one ceremony: the Person is shown several pending requests and confirms
 *   once. Each request keeps its own Acceptance, statement and hash; the ceremony's hash covers
 *   every request, its version, its content hash and its statement, so a bundle whose content moved
 *   since it was shown is refused as a whole.
 */

export const ACCEPTANCE_LEVELS = ['acknowledgement', 'simple_signature', 'qualified_signature'] as const;
export type AcceptanceLevel = (typeof ACCEPTANCE_LEVELS)[number];

/** The levels Huvela records itself; the others need a Signature Provider. */
export const BUILT_IN_LEVELS: readonly AcceptanceLevel[] = ['acknowledgement', 'simple_signature'];

export const ACCEPTANCE_REQUEST_STATES = ['pending', 'accepted', 'superseded', 'withdrawn', 'refused', 'unable'] as const;
export type AcceptanceRequestState = (typeof ACCEPTANCE_REQUEST_STATES)[number];

/**
 * How the Acceptance was given: the Person's own signed-in session, a provider, a hand-signed copy
 * recorded on the Person's behalf by someone else, who is named, or the Person's Worker PIN at an
 * enrolled kiosk, which is named.
 */
export const AUTHENTICATION_METHODS = ['host_session', 'signature_provider', 'recorded_on_behalf', 'kiosk_pin'] as const;
export type AuthenticationMethod = (typeof AUTHENTICATION_METHODS)[number];

/**
 * The levels a kiosk records: an acknowledgement only. A Worker PIN proves that
 * this person presented it at this Device (ADR 0173), which is not enough to sign; whether it is
 * enough for a given act stays a question for the area that asks (not legal advice).
 */
export const KIOSK_LEVELS: readonly AcceptanceLevel[] = ['acknowledgement'];

/** What a record made on someone's behalf says happened: they signed the copy, refused, or could not sign. */
export const ON_BEHALF_OUTCOMES = ['signed', 'refused', 'unable'] as const;
export type OnBehalfOutcome = (typeof ON_BEHALF_OUTCOMES)[number];

/** How many requests one ceremony may complete. */
export const BUNDLE_LIMIT = 50;

/** The locales a statement is written in. */
export const STATEMENT_LOCALES = ['pt-br', 'en', 'es'] as const;
export type StatementLocale = (typeof STATEMENT_LOCALES)[number];

const rank = (level: AcceptanceLevel) => ACCEPTANCE_LEVELS.indexOf(level);

/** The higher of two levels. */
export function higherLevel(a: AcceptanceLevel, b: AcceptanceLevel): AcceptanceLevel {
  return rank(a) >= rank(b) ? a : b;
}

/**
 * The level a request needs: what the requester declared (an acknowledgement when nothing was),
 * raised to the Country Pack's minimum for the document type when the pack has one.
 */
export function requiredLevel(input: { readonly declared?: AcceptanceLevel | null; readonly packMinimum?: AcceptanceLevel | null }): AcceptanceLevel {
  const declared = input.declared ?? 'acknowledgement';
  return input.packMinimum ? higherLevel(declared, input.packMinimum) : declared;
}

/** Whether Huvela can record a level itself, or a registered Signature Provider can. */
export function levelAvailable(level: AcceptanceLevel, providerLevels: readonly AcceptanceLevel[]): boolean {
  return BUILT_IN_LEVELS.includes(level) || providerLevels.includes(level);
}

/**
 * What the person states when they accept, by level and locale. This is the text recorded in the
 * Acceptance, so it lives here rather than in the screens' copy: the screen shows what the server
 * returns. A statement with an agreed value names it after the text.
 */
const STATEMENTS: Record<AcceptanceLevel, Record<StatementLocale, string>> = {
  acknowledgement: {
    'pt-br': 'Declaro que li o documento acima, na versão apresentada, e tomei ciência do seu conteúdo.',
    'en': 'I state that I have read the document above, in the version shown, and taken note of its content.',
    'es': 'Declaro que he leído el documento anterior, en la versión presentada, y he tomado conocimiento de su contenido.',
  },
  simple_signature: {
    'pt-br': 'Declaro que li o documento acima, na versão apresentada, e concordo com o seu conteúdo, assinando-o eletronicamente.',
    'en': 'I state that I have read the document above, in the version shown, and agree to its content, signing it electronically.',
    'es': 'Declaro que he leído el documento anterior, en la versión presentada, y estoy de acuerdo con su contenido, firmándolo electrónicamente.',
  },
  qualified_signature: {
    'pt-br': 'Assino o documento acima, na versão apresentada, com assinatura qualificada.',
    'en': 'I sign the document above, in the version shown, with a qualified signature.',
    'es': 'Firmo el documento anterior, en la versión presentada, con firma cualificada.',
  },
};

const AGREED_VALUE_LABEL: Record<StatementLocale, string> = {
  'pt-br': 'Valor acordado',
  'en': 'Agreed value',
  'es': 'Valor acordado',
};

export const isStatementLocale = (value: string): value is StatementLocale => (STATEMENT_LOCALES as readonly string[]).includes(value);

/** The locale a statement is shown in: the one asked for when it is offered, else Portuguese (the default locale). */
export function statementLocale(asked: string | null | undefined): StatementLocale {
  const normal = (asked ?? '').toLowerCase();
  return isStatementLocale(normal) ? normal : 'pt-br';
}

/** The exact statement a person accepts at a level, in a locale, with the agreed value when there is one. */
export function statementFor(level: AcceptanceLevel, locale: StatementLocale, agreedValue: string | null): string {
  const text = STATEMENTS[level][locale];
  return agreedValue === null ? text : `${text} ${AGREED_VALUE_LABEL[locale]}: ${agreedValue}`;
}

/** Why an Acceptance is refused; the copy is `huvela.documents.errors.<rule>`. */
export type AcceptanceRefusal
  = | 'acceptance_closed'
    | 'version_superseded'
    | 'content_changed'
    | 'level_not_available'
    | 'confirmation_required';

/** Why a bundle is refused as a whole; the copy is `huvela.acceptance.errors.<rule>`. */
export type BundleRefusal
  = | 'bundle_empty'
    | 'bundle_too_large'
    | 'bundle_repeated'
    | 'bundle_of_several_people';

/** Whether a list of request ids can be one ceremony: not empty, within the limit, no repeats. */
export function bundleProblem(ids: readonly string[]): BundleRefusal | null {
  if (ids.length === 0) return 'bundle_empty';
  if (ids.length > BUNDLE_LIMIT) return 'bundle_too_large';
  if (new Set(ids).size !== ids.length) return 'bundle_repeated';
  return null;
}

/**
 * Whether a person may accept a request now: it is pending, its version is still the one in force,
 * the text they were shown is the text stored, the level can be recorded here, and they confirmed.
 */
export function acceptable(request: {
  readonly state: AcceptanceRequestState;
  readonly level: AcceptanceLevel;
  readonly versionId: string;
  readonly contentHash: string;
}, facts: {
  readonly currentVersionId: string | null;
  readonly shownHash: string;
  readonly confirmed: boolean;
}): { readonly ok: true } | { readonly refused: AcceptanceRefusal } {
  if (request.state !== 'pending') return { refused: request.state === 'superseded' ? 'version_superseded' : 'acceptance_closed' };
  if (facts.currentVersionId !== request.versionId) return { refused: 'version_superseded' };
  if (facts.shownHash.toLowerCase() !== request.contentHash) return { refused: 'content_changed' };
  if (!BUILT_IN_LEVELS.includes(request.level)) return { refused: 'level_not_available' };
  if (!facts.confirmed) return { refused: 'confirmation_required' };
  return { ok: true };
}

/** What one Acceptance proves: the fields its evidence hash covers. */
export interface AcceptanceRecord {
  readonly organizationId: string;
  readonly requestId: string;
  readonly documentId: string;
  readonly versionId: string;
  readonly personId: string;
  readonly level: AcceptanceLevel;
  /** SHA-256 of exactly the bytes shown. */
  readonly contentHash: string;
  readonly statement: string;
  readonly agreedValue: string | null;
  readonly locale: StatementLocale;
  /** UTC instant, ISO 8601. */
  readonly acceptedAt: string;
  readonly authenticationMethod: AuthenticationMethod;
  readonly hostUserId: string;
  readonly addressHash: string | null;
  readonly userAgent: string | null;
  /** The ceremony that completed it with others, and that ceremony's hash. */
  readonly bundleId?: string | null;
  readonly ceremonyHash?: string | null;
  /** The record of the hand-signed copy it was recorded from. */
  readonly onBehalfId?: string | null;
  /** The kiosk at which the Person presented their Worker PIN. */
  readonly deviceId?: string | null;
}

const V1_KEYS: readonly (keyof AcceptanceRecord)[] = [
  'organizationId', 'requestId', 'documentId', 'versionId', 'personId', 'level', 'contentHash', 'statement', 'agreedValue', 'locale',
  'acceptedAt', 'authenticationMethod', 'hostUserId', 'addressHash', 'userAgent',
];
const V2_KEYS: readonly (keyof AcceptanceRecord)[] = [...V1_KEYS, 'bundleId', 'ceremonyHash', 'onBehalfId'];
const V3_KEYS: readonly (keyof AcceptanceRecord)[] = [...V2_KEYS, 'deviceId'];

function canonicalForm(record: AcceptanceRecord): { readonly version: string; readonly keys: readonly (keyof AcceptanceRecord)[] } {
  if ((record.deviceId ?? null) !== null) return { version: 'v3', keys: V3_KEYS };
  const extended = (record.bundleId ?? null) !== null || (record.ceremonyHash ?? null) !== null || (record.onBehalfId ?? null) !== null;
  return extended ? { version: 'v2', keys: V2_KEYS } : { version: 'v1', keys: V1_KEYS };
}

/**
 * The canonical text of an Acceptance (fixed key order, JSON-escaped values): hashed into the
 * Acceptance's evidence hash, so a changed field no longer matches the Evidence Chain. One given
 * alone in the app keeps the first form; one given in a ceremony or recorded on behalf adds the
 * ceremony and the paper record; one given at a kiosk adds the Device.
 */
export function canonicalAcceptance(record: AcceptanceRecord): string {
  const { version, keys } = canonicalForm(record);
  return `huvela.acceptance.${version}\n${keys.map(key => `${key}=${JSON.stringify(record[key] ?? null)}`).join('\n')}`;
}

/** One request as a ceremony shows it. */
export interface CeremonyItem {
  readonly requestId: string;
  /** The request's version when it was shown. */
  readonly version: number;
  readonly contentHash: string;
  readonly statement: string;
}

/**
 * The canonical text of a ceremony: every request shown, in id order, with its version, the hash
 * of its text and its statement, and the locale. Its hash is what the screen sends back; a request
 * added, removed, changed or answered meanwhile gives another hash.
 */
export function canonicalCeremony(items: readonly CeremonyItem[], locale: StatementLocale): string {
  const lines = [...items]
    .sort((a, b) => (a.requestId < b.requestId ? -1 : a.requestId > b.requestId ? 1 : 0))
    .map(item => JSON.stringify([item.requestId, item.version, item.contentHash, item.statement]));
  return `huvela.acceptance.ceremony.v1\nlocale=${JSON.stringify(locale)}\n${lines.join('\n')}`;
}

/** What one record made on someone's behalf proves: the fields its evidence hash covers. */
export interface OnBehalfEvidence {
  readonly organizationId: string;
  /** The request it answers, or the external signer it records. */
  readonly requestId: string | null;
  readonly signerId: string | null;
  readonly documentId: string;
  readonly versionId: string;
  readonly personId: string | null;
  readonly outcome: OnBehalfOutcome;
  /** The scanned copy: its version and the SHA-256 of its bytes. */
  readonly signedVersionId: string | null;
  readonly signedHash: string | null;
  /** The date written on the paper, ISO. */
  readonly signedOn: string;
  readonly witnesses: readonly string[];
  readonly note: string | null;
  readonly recordedBy: string;
  readonly recordedByPersonId: string | null;
  readonly recordedAt: string;
  readonly bundleId: string | null;
}

/** The canonical text of a record made on someone's behalf (fixed key order, JSON-escaped values). */
export function canonicalOnBehalf(record: OnBehalfEvidence): string {
  const keys: readonly (keyof OnBehalfEvidence)[] = [
    'organizationId', 'requestId', 'signerId', 'documentId', 'versionId', 'personId', 'outcome', 'signedVersionId', 'signedHash', 'signedOn',
    'witnesses', 'note', 'recordedBy', 'recordedByPersonId', 'recordedAt', 'bundleId',
  ];
  return `huvela.acceptance.on_behalf.v1\n${keys.map(key => `${key}=${JSON.stringify(record[key])}`).join('\n')}`;
}

/** Why a record on someone's behalf is refused before anything is written; the copy is `huvela.acceptance.errors.<rule>`. */
export type OnBehalfRefusal
  = | 'signed_copy_required'
    | 'note_required'
    | 'too_many_witnesses';

/** The most witnesses one record names. */
export const WITNESS_LIMIT = 5;

/**
 * Whether what the recorder typed is enough: a signature needs the scanned copy; a refusal or an
 * inability needs a note saying what happened (the witnesses are optional and bounded). The
 * witnesses a refusal needs in law await specialist validation; not legal advice.
 */
export function onBehalfProblem(input: {
  readonly outcome: OnBehalfOutcome;
  readonly hasSignedCopy: boolean;
  readonly note: string | null;
  readonly witnesses: readonly string[];
}): OnBehalfRefusal | null {
  if (input.outcome === 'signed' && !input.hasSignedCopy) return 'signed_copy_required';
  if (input.outcome !== 'signed' && input.note === null) return 'note_required';
  if (input.witnesses.length > WITNESS_LIMIT) return 'too_many_witnesses';
  return null;
}

/** Witness names as recorded: trimmed, blanks dropped, repeats kept once. */
export function witnessList(names: readonly string[] | null | undefined): string[] {
  return [...new Set((names ?? []).map(name => name.trim()).filter(name => name !== ''))];
}

/** A user agent kept as evidence: trimmed and bounded, `null` when absent. */
export function boundedUserAgent(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text === '' ? null : text.slice(0, 400);
}
