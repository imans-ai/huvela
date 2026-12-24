/**
 * How a structure form shows a refused command: the message on the fields the server named, or in
 * the strip above the actions when it named none of the form's fields. The input stays as typed.
 */
import type { HuvelaCommand } from '../screens';
import { placeFailure } from './forms';

/** The part of `useImansForm` this needs. */
interface FormErrors {
  clearErrors(): void;
  setServerErrors(map: Record<string, string>): void;
  readonly formError: { value: string | null };
}

export function showFailure(form: FormErrors, command: Pick<HuvelaCommand<unknown, unknown>, 'fields' | 'message'>, formFields: readonly string[]): void {
  const placed = placeFailure(command.fields, formFields);
  const message = command.message ?? '';
  form.clearErrors();
  if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, message])));
  if (placed.strip) form.formError.value = message;
}

/** A key for one opened create form: a repeated submit of the same form creates one record. */
export function newIdempotencyKey(): string {
  return `structure:${globalThis.crypto.randomUUID()}`;
}

/** The viewer's own time zone, the default of a new record. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
