/**
 * How an adjustment form shows a refused command: the message on the fields the server named, or
 * in the strip above the actions when it named none of the form's fields. The input stays as typed.
 */
import type { HuvelaCommand } from '../../../kernel/screens';

/** The part of `useImansForm` this needs. */
interface FormErrors {
  clearErrors(): void;
  setServerErrors(map: Record<string, string>): void;
  readonly formError: { value: string | null };
}

export function showRowFailure(form: FormErrors, command: Pick<HuvelaCommand<unknown, unknown>, 'fields' | 'message'>, formFields: readonly string[]): void {
  const message = command.message ?? '';
  const named = [...new Set(command.fields.map(path => path.split('.')[0] ?? path))].filter(field => formFields.includes(field));
  form.clearErrors();
  if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
  else form.formError.value = message;
}
