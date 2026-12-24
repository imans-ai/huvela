/**
 * The rules of a Worker PIN and of the one-time code it is set from (ADR 0173). Pure.
 *
 * - A Worker PIN is exactly six digits. It may not be one digit repeated (`111111`), a run up or
 *   down (`123456`, `987654`), or the code the worker identifies with at the kiosk (their
 *   Registration Number) or its last six digits.
 * - A one-time code is eight digits, typed on the kiosk's keypad. Spaces and hyphens a person adds
 *   while copying it are ignored. It expires `CODE_VALIDITY_DAYS` days after HR issues it.
 */

/** How many digits a Worker PIN has. */
export const PIN_LENGTH = 6;

/** How many digits a one-time code has. */
export const CODE_LENGTH = 8;

/** How long a one-time code may be used after it was issued, in days. */
export const CODE_VALIDITY_DAYS = 7;

/** Why a PIN is refused. */
export const PIN_PROBLEMS = ['pin_format', 'pin_repeated', 'pin_sequence', 'pin_matches_code'] as const;
export type PinProblem = (typeof PIN_PROBLEMS)[number];

const DIGITS = /^\d+$/;

/** Whether every step from one digit to the next is the same `step` (+1 or -1). */
function isRun(pin: string, step: 1 | -1): boolean {
  for (let index = 1; index < pin.length; index += 1) {
    if (pin.charCodeAt(index) - pin.charCodeAt(index - 1) !== step) return false;
  }
  return true;
}

/**
 * The first rule a proposed PIN breaks, or `null` when it may be set. `identifier` is what the
 * worker types at the kiosk to say who they are (a Registration Number or a badge code).
 */
export function pinProblem(pin: string, identifier?: string | null): PinProblem | null {
  if (pin.length !== PIN_LENGTH || !DIGITS.test(pin)) return 'pin_format';
  if (new Set(pin).size === 1) return 'pin_repeated';
  if (isRun(pin, 1) || isRun(pin, -1)) return 'pin_sequence';
  const own = (identifier ?? '').replace(/\D/g, '');
  if (own.length >= PIN_LENGTH && (own === pin || own.endsWith(pin))) return 'pin_matches_code';
  return null;
}

/** Whether a typed PIN has the shape of one (six digits); what is checked before any hashing. */
export function looksLikePin(pin: string): boolean {
  return pin.length === PIN_LENGTH && DIGITS.test(pin);
}

/** A one-time code as typed, without the spaces and hyphens a person adds; `null` when it cannot be one. */
export function normaliseCode(typed: string): string | null {
  const code = typed.replace(/[\s-]/g, '');
  return code.length === CODE_LENGTH && DIGITS.test(code) ? code : null;
}

/** A one-time code as HR reads it out: two groups of four digits. */
export function formatCode(code: string): string {
  return `${code.slice(0, 4)} ${code.slice(4)}`;
}

/** The identifier a worker typed or a badge gave, trimmed; `null` when nothing is left. */
export function normaliseIdentifier(typed: string): string | null {
  const identifier = typed.trim();
  return identifier === '' || identifier.length > 64 ? null : identifier;
}
