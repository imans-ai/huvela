import type { Id } from '../../../kernel/ids';
import { HuvelaError } from '../../../kernel/errors';

export const ARTICLE_READERS = ['everyone', 'managers', 'desk'] as const;
export const ARTICLE_STAGES = ['worker', 'pre_hire', 'former'] as const;
export type ArticleStage = (typeof ARTICLE_STAGES)[number];
export const KNOWLEDGE_KEY = 'huvela.services.knowledge';
export const KNOWLEDGE_WRITE = 'huvela.knowledge.write';

export interface ArticleText {
  readonly title: string;
  readonly summary: string;
  readonly body: string;
  readonly changeNote?: string;
  readonly keywords?: readonly string[];
}

export interface DraftText extends ArticleText {
  readonly author: string;
  readonly authorPersonId: Id | null;
  readonly html: string;
}

export function invalid(rule: string, field?: string): never {
  const i18nKey = `${KNOWLEDGE_KEY}.errors.${rule}`;
  throw new HuvelaError('invalid_input', { i18nKey, details: { rule, ...(field ? { issues: [{ path: [field], code: rule, message: i18nKey }] } : {}) } });
}

export function articleKey(key: string): string {
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(key)) invalid('key', 'key');
  return key;
}

export function dataLocale(value: string): string {
  const folded = value.toLowerCase();
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(folded) || folded.length > 35) invalid('locale', 'locale');
  return folded;
}

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[char]!);

function linkTo(target: string): string {
  if (/^https:\/\/[^\s<>]+$/i.test(target)) {
    try {
      const url = new URL(target);
      if (!url.username && !url.password) return url.href;
    }
    catch { /* Refuse malformed targets. */ }
  }
  const match = /^(article|service|policy):([a-z0-9._-]+)$/.exec(target);
  if (match?.[1] === 'article') return `/huvela/me/help/${articleKey(match[2]!)}`;
  if (match?.[1] === 'service' && /^[a-z0-9_-]+\.[a-z0-9_-]+$/.test(match[2]!)) return `/huvela/me/services/${match[2]}`;
  if (match?.[1] === 'policy' && /^[a-f0-9-]{36}$/.test(match[2]!)) return `/huvela/me/documents`;
  return invalid('link', 'body');
}

function inline(value: string): string {
  let html = '';
  let end = 0;
  for (const token of value.matchAll(/!?\[([^\]\n]*)\]\(([^)\n]*)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g)) {
    const start = token.index!;
    html += escape(value.slice(end, start));
    if (token[0].startsWith('!')) invalid('image', 'body');
    if (token[1] !== undefined) {
      const label = token[1].trim();
      if (!label || /^(?:https?:|click here$|clique aqui$|haz clic aquí$)/i.test(label)) invalid('link', 'body');
      html += `<a href="${escape(linkTo(token[2]!))}">${escape(label)}</a>`;
    }
    else if (token[3]) html += `<strong>${escape(token[3])}</strong>`;
    else html += `<em>${escape(token[4]!)}</em>`;
    end = start + token[0].length;
  }
  return html + escape(value.slice(end));
}

function render(body: string): string {
  if (/<\/?[a-z!]/i.test(body)) invalid('markup', 'body');
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let list: 'ol' | 'ul' | null = null;
  let hasHeading = false;
  const flush = () => {
    if (paragraph.length) blocks.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    const bullet = /^([-*]|\d+\.)\s+(.+)$/.exec(line);
    const nextList = bullet ? (/\d/.test(bullet[1]!) ? 'ol' : 'ul') : null;
    if (list && list !== nextList) blocks.push(`</${list}>`);
    if (bullet && nextList) {
      flush();
      if (list !== nextList) blocks.push(`<${nextList}>`);
      blocks.push(`<li>${inline(bullet[2]!)}</li>`);
    }
    else if (line.startsWith('#')) {
      flush();
      const heading = /^(##|###)\s+(.+)$/.exec(line);
      if (!heading || (heading[1] === '###' && !hasHeading)) invalid('heading', 'body');
      const level = heading[1]!.length;
      hasHeading ||= level === 2;
      blocks.push(`<h${level}>${inline(heading[2]!)}</h${level}>`);
    }
    else if (line) paragraph.push(line);
    else flush();
    list = nextList;
  }
  if (list) blocks.push(`</${list}>`);
  flush();
  return blocks.join('\n');
}

// Catch common CPF forms without treating every 11-digit reference as personal data.
function hasPersonalIdentifier(text: string): boolean {
  return [...text.matchAll(/\b(?:\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})\b/g)].some(([match]) => {
    const digits = match.replace(/\D/g, '').split('').map(Number);
    if (new Set(digits).size < 2) return false;
    return [9, 10].every(size => ((digits.slice(0, size).reduce((sum, digit, i) => sum + digit * (size + 1 - i), 0) * 10) % 11) % 10 === digits[size]);
  });
}

export function checkText(input: ArticleText): { text: ArticleText & { html: string }; emailWarning: boolean } {
  const { title, summary, body, changeNote } = input;
  const keywords = input.keywords ?? [];
  if (!title.trim() || title.length > 160 || summary.length > 200 || body.length > 30_000 || (changeNote?.length ?? 0) > 500
    || keywords.length > 20 || keywords.some(word => word.length > 80)) invalid('length');
  const combined = [title, summary, body, changeNote, ...keywords].join('\n');
  if (hasPersonalIdentifier(combined)) invalid('personal_data');
  return {
    text: { title: title.trim(), summary: summary.trim(), body: body.trim(), changeNote: changeNote?.trim() ?? '', keywords, html: render(body) },
    emailWarning: /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(combined),
  };
}
