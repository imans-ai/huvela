/**
 * How a failed request of the screens API (`/api/huvela/ui/*`) becomes a page state and a message.
 * Pure: no Nuxt, no Vue. The route wrapper answers an `HuvelaError` as `{ code, i18nKey, params,
 * details }` with its HTTP status, and anything else as `internal` with a correlation id.
 */

/**
 * The state of a data region: the App Shell's six (`ImansPageStatus`) plus `no-access`, which a
 * missing Permission or Grant puts a region in. It is a state with its own copy, not an error.
 */
export type RegionStatus = 'ready' | 'loading' | 'empty' | 'no-results' | 'not-found' | 'error' | 'no-access';

/** A failed request, described. */
export interface Failure {
  /** The `HuvelaError` code, `internal` (a bug or a Host failure) or `unreachable` (no answer). */
  readonly code: string;
  /** The state it puts a data region in. */
  readonly state: Extract<RegionStatus, 'no-access' | 'not-found' | 'error'>;
  /** Copy to show: `t(failure.i18nKey, failure.params)`. */
  readonly i18nKey: string;
  readonly params: Readonly<Record<string, unknown>>;
  /** Dotted paths of the input fields an `invalid_input` names, for a form to mark. */
  readonly fields: readonly string[];
}

const UNREACHABLE = 'huvela.nav.states.unreachable';

const STATE_OF: Record<string, Failure['state']> = {
  no_permission: 'no-access',
  no_access: 'no-access',
  not_found: 'not-found',
};

/** The code an answer without a screens-API body most likely means. */
const CODE_OF_STATUS: Record<number, string> = { 400: 'invalid_input', 403: 'no_permission', 404: 'not_found', 409: 'version_conflict' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldsOf(details: unknown): string[] {
  if (!isRecord(details) || !Array.isArray(details.issues)) return [];
  return details.issues
    .map(issue => (isRecord(issue) && Array.isArray(issue.path) ? issue.path.map(String).join('.') : ''))
    .filter(path => path !== '');
}

/** Describes what `$fetch`, `useAsyncData` or `useFetch` threw for a request to the screens API. */
export function describeFailure(error: unknown): Failure {
  const statusCode = isRecord(error) ? Number(error.statusCode ?? error.status) || null : null;
  const body = isRecord(error) && isRecord(error.data) ? error.data : null;

  if (body && typeof body.code === 'string' && typeof body.i18nKey === 'string') {
    return {
      code: body.code,
      state: STATE_OF[body.code] ?? 'error',
      i18nKey: body.i18nKey,
      params: isRecord(body.params) ? body.params : {},
      fields: fieldsOf(body.details),
    };
  }
  const code = statusCode === null ? 'unreachable' : CODE_OF_STATUS[statusCode] ?? 'internal';
  return {
    code,
    state: STATE_OF[code] ?? 'error',
    i18nKey: code === 'unreachable' || code === 'internal' ? UNREACHABLE : `huvela.errors.${code}`,
    params: {},
    fields: [],
  };
}
