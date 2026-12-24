/**
 * Document Templates and their rendering. Pure: the entry point stores what this returns.
 *
 * - A template body is plain text with Merge Fields written `{{ field.key }}`. A key is lowercase
 *   segments joined by dots. Anything else between the braces (an expression, a filter, a
 *   condition, a call) is refused when the version is published: a template names fields, it never
 *   computes.
 * - Every field a body names must be registered (in code, with its Data Class); publishing refuses
 *   an unknown one, so generation never meets it.
 * - Rendering escapes the template text and every value, turns blank-line separated blocks into
 *   paragraphs and single line breaks into `<br>`, and wraps the result in a small, fixed HTML
 *   page. No markup from a template or a value reaches the output; what is stored is exactly what
 *   a reader is shown, and its hash covers every character.
 * - `RENDERER_VERSION` names this rendering; it is stored with every generated version, so a later
 *   renderer never changes what an earlier Document says.
 */

/** The version of the renderer below; raise it with any change to the output. */
export const RENDERER_VERSION = 'html-1';

const KEY = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
const PLACEHOLDER = /\{\{([^{}]*)\}\}/g;

export const isFieldKey = (value: string) => KEY.test(value);

/** Why a template body is refused; the copy is `huvela.documents.errors.<rule>`. */
export type TemplateRefusal
  = | 'template_empty'
    | 'merge_expression_refused'
    | 'merge_field_unknown'
    | 'merge_braces_unbalanced';

export type ParsedBody
  = | { readonly fields: readonly string[] }
    | { readonly refused: TemplateRefusal; readonly at: string };

/**
 * The Merge Fields a body names, in order of first use, or why it is refused: empty, an expression
 * between braces, a field nobody registered, or a stray brace pair.
 */
export function parseBody(body: string, registered: Pick<ReadonlySet<string>, 'has'>): ParsedBody {
  if (body.trim() === '') return { refused: 'template_empty', at: '' };
  const fields: string[] = [];
  for (const match of body.matchAll(PLACEHOLDER)) {
    const key = (match[1] ?? '').trim();
    if (!isFieldKey(key)) return { refused: 'merge_expression_refused', at: match[0] };
    if (!registered.has(key)) return { refused: 'merge_field_unknown', at: key };
    if (!fields.includes(key)) fields.push(key);
  }
  const rest = body.replace(PLACEHOLDER, '');
  if (rest.includes('{{') || rest.includes('}}')) return { refused: 'merge_braces_unbalanced', at: '' };
  return { fields };
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, character => ESCAPES[character] ?? character);
}

/** Escaped text as paragraphs: blank lines split paragraphs, single line breaks become `<br>`. */
function paragraphs(text: string): string {
  return text.replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .filter(block => block !== '')
    .map(block => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/** The fixed page every generated Document is: the title and the paragraphs, nothing else. */
function page(title: string, language: string, content: string): string {
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(language)}">`,
    '<head>',
    '<meta charset="utf-8">',
    `<meta name="generator" content="huvela ${RENDERER_VERSION}">`,
    `<title>${escapeHtml(title)}</title>`,
    '<style>body{font-family:system-ui,sans-serif;line-height:1.5;max-width:42rem;margin:1.5rem auto;padding:0 1rem;color:#1f2937}h1{font-size:1.25rem}</style>',
    '</head>',
    '<body>',
    `<h1>${escapeHtml(title)}</h1>`,
    content,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** Plain text as a generated HTML Document (a Policy Document's text: no Merge Fields). */
export function renderText(input: { readonly title: string; readonly text: string; readonly language: string }): string {
  return page(input.title, input.language, paragraphs(input.text));
}

export type MergeResult
  = | { readonly html: string }
    | { readonly refused: 'merge_value_missing'; readonly at: string };

/**
 * A template body with its Merge Fields replaced by the values given, as a generated HTML
 * Document. Every field the body names needs a value (an empty string is a value); the body was
 * checked when it was published, so only registered keys appear in it.
 */
export function renderTemplate(input: {
  readonly title: string;
  readonly body: string;
  readonly values: Readonly<Record<string, string>>;
  readonly language: string;
}): MergeResult {
  const missing: string[] = [];
  const merged = input.body.replace(PLACEHOLDER, (whole, inner: string) => {
    const key = inner.trim();
    const value = Object.hasOwn(input.values, key) ? input.values[key] : undefined;
    if (value === undefined) {
      missing.push(key);
      return whole;
    }
    return value;
  });
  const [first] = missing;
  if (first !== undefined) return { refused: 'merge_value_missing', at: first };
  return { html: page(input.title, input.language, paragraphs(merged)) };
}
