/** The editor's dates: pure, with no Nuxt or Vue runtime import. */

/**
 * A `datetime-local` value (`2026-11-20T09:00`, the browser's zone) as an instant, or `null` when
 * empty; the reverse for showing a stored instant in the field.
 */
export function instantFromLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function localFromInstant(instant: string | null): string {
  if (!instant) return '';
  const date = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
