/**
 * Reply Templates, as pure functions: a Desk's ready texts, per data locale, that an agent inserts
 * into a Reply. A template inserts text and changes no state; the agent still reads, edits and
 * sends the Reply.
 *
 * A template may use four fields, written in braces: `{person_name}` (the requester's everyday
 * name), `{protocol}`, `{service}` (the Service's label) and `{agent_name}` (the agent's everyday
 * name). Any other brace word is refused when the template is saved, so a template never prints a
 * field nobody fills.
 */

export const TEMPLATE_LOCALES = ['pt-br', 'en', 'es'] as const;
export type TemplateLocale = (typeof TEMPLATE_LOCALES)[number];

export const TEMPLATE_FIELDS = ['person_name', 'protocol', 'service', 'agent_name'] as const;
export type TemplateField = (typeof TEMPLATE_FIELDS)[number];

export const MAX_TEMPLATE_TITLE = 120;
/** As long as a Reply. */
export const MAX_TEMPLATE_BODY = 5000;

const KEY = /^[a-z][a-z0-9_]{0,59}$/;
const FIELD = /\{([a-z_]+)\}/g;

export interface ReplyTemplateDefinition {
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  readonly body: string;
  readonly retired: boolean;
}

export type TemplateProblem = { readonly rule: string; readonly field: readonly (string | number)[]; readonly params?: Readonly<Record<string, string | number>> };

/** The template, cleaned, or the first problem found. */
export function checkTemplate(input: { key?: unknown; locale?: unknown; title?: unknown; body?: unknown; retired?: unknown }): ReplyTemplateDefinition | TemplateProblem {
  if (typeof input.key !== 'string' || !KEY.test(input.key)) return { rule: 'template_key', field: ['key'] };
  if (typeof input.locale !== 'string' || !(TEMPLATE_LOCALES as readonly string[]).includes(input.locale)) return { rule: 'template_locale', field: ['locale'] };
  const title = typeof input.title === 'string' ? input.title.trim().replace(/\s+/g, ' ') : '';
  if (title === '') return { rule: 'title_required', field: ['title'] };
  if ([...title].length > MAX_TEMPLATE_TITLE) return { rule: 'title_too_long', field: ['title'], params: { max: MAX_TEMPLATE_TITLE } };
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (body === '') return { rule: 'body_required', field: ['body'] };
  if ([...body].length > MAX_TEMPLATE_BODY) return { rule: 'body_too_long', field: ['body'], params: { max: MAX_TEMPLATE_BODY } };
  for (const match of body.matchAll(FIELD)) {
    const name = match[1] ?? '';
    if (!(TEMPLATE_FIELDS as readonly string[]).includes(name)) return { rule: 'unknown_template_field', field: ['body'], params: { name } };
  }
  if (input.retired !== undefined && typeof input.retired !== 'boolean') return { rule: 'retired_flag', field: ['retired'] };
  return { key: input.key, locale: input.locale as TemplateLocale, title, body, retired: input.retired === true };
}

export const isTemplateProblem = (value: ReplyTemplateDefinition | TemplateProblem): value is TemplateProblem => 'rule' in value;

/** The text with its four fields filled; other text in braces stays as it was typed. */
export function renderTemplate(body: string, values: Readonly<Record<TemplateField, string>>): string {
  return body.replace(FIELD, (whole, name: string) => ((TEMPLATE_FIELDS as readonly string[]).includes(name) ? values[name as TemplateField] : whole));
}
