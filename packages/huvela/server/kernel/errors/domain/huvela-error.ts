/**
 * The one typed error family of Huvela (ADR 0010, ADR 0013).
 *
 * Every failure an operation reports on purpose is an `HuvelaError` with a
 * stable `code` from a closed list and an i18n key the screens translate. The
 * route wrapper maps the code to HTTP; nothing else inspects messages.
 */

/** The closed list of error codes. Adding one is a decision that binds every screen. */
export const ERROR_CODES = [
  'not_found',
  'invalid_input',
  'no_permission',
  'no_access',
  'version_conflict',
  'idempotency_replay',
  'unsupported',
  'stale_dataset',
  'domain_rule_violated',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Values interpolated into the translated message. Never personal data of a sensitive Data Class. */
export type ErrorParams = Readonly<Record<string, string | number>>;

export interface HuvelaErrorOptions {
  /** English text for logs; the screens show the translated `i18nKey`, never this. */
  message?: string;
  /**
   * A more specific copy key than the code's default (`huvela.errors.<code>`), such as the rule an
   * area reports with `domain_rule_violated` (`huvela.<area>.errors.<rule>`).
   */
  i18nKey?: string;
  params?: ErrorParams;
  /** Machine-readable detail for the caller (field issues of invalid input, the current version). */
  details?: unknown;
  cause?: unknown;
}

/** What crosses the wire for an `HuvelaError`. */
export interface HuvelaErrorBody {
  code: ErrorCode;
  i18nKey: string;
  params: ErrorParams;
  details?: unknown;
}

const I18N_KEY = /^huvela\.[a-z0-9_.-]+$/i;

/** The default copy key of an error code, present in the `common` locale file of every locale. */
export function errorI18nKey(code: ErrorCode): string {
  return `huvela.errors.${code}`;
}

export class HuvelaError extends Error {
  readonly code: ErrorCode;
  readonly i18nKey: string;
  readonly params: ErrorParams;
  readonly details: unknown;

  constructor(code: ErrorCode, options: HuvelaErrorOptions = {}) {
    if (!(ERROR_CODES as readonly string[]).includes(code)) throw new TypeError(`Unknown Huvela error code: ${String(code)}`);
    if (options.i18nKey !== undefined && !I18N_KEY.test(options.i18nKey)) {
      throw new TypeError(`A Huvela error copy key starts with "huvela.": ${options.i18nKey}`);
    }
    super(options.message ?? code, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'HuvelaError';
    this.code = code;
    this.i18nKey = options.i18nKey ?? errorI18nKey(code);
    this.params = Object.freeze({ ...options.params });
    this.details = options.details;
  }

  /** Whether `value` is an `HuvelaError`, optionally of one code. */
  static is(value: unknown, code?: ErrorCode): value is HuvelaError {
    return value instanceof HuvelaError && (code === undefined || value.code === code);
  }

  toJSON(): HuvelaErrorBody {
    return {
      code: this.code,
      i18nKey: this.i18nKey,
      params: this.params,
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}
