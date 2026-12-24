/**
 * How an access form shows a refused command: the message on the fields the server named, or in the
 * strip above the actions when it named none of the form's fields. The input stays as typed.
 */
import type { HuvelaCommand } from '../screens';

/** The part of `useImansForm` this needs. */
interface FormErrors {
  clearErrors(): void;
  setServerErrors(map: Record<string, string>): void;
  readonly formError: { value: string | null };
}

export function showFailure(form: FormErrors, command: Pick<HuvelaCommand<unknown, unknown>, 'fields' | 'message'>, formFields: readonly string[]): void {
  const known = command.fields.filter(field => formFields.includes(field) || formFields.includes(field.split('.')[0]!));
  const message = command.message ?? '';
  form.clearErrors();
  if (known.length > 0) form.setServerErrors(Object.fromEntries(known.map(field => [field, message])));
  else form.formError.value = message;
}

/** A key for one opened create form: a repeated submit of the same form creates one record. */
export function newIdempotencyKey(): string {
  return `access:${globalThis.crypto.randomUUID()}`;
}
