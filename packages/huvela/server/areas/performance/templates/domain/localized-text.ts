/** A text per locale (`pt-br`, `en`, `es`). */
export type LocalizedText = Readonly<Record<string, string>>;

/** A text in a locale, else the default locale, else the first one written. */
export function textIn(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  return text[locale] ?? text['pt-br'] ?? Object.values(text)[0] ?? '';
}
