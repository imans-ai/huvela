/**
 * The Compensation Letter: generated at approval for each changed row and delivered with the
 * applied Movement. Its Merge Fields are the old and new pay, the increase, the Job before and
 * after, the effective date, and the range only where the structure shares it with the person
 * (`own_range`). Rendered as escaped HTML in one locale. Pure.
 */

export interface LetterContent {
  readonly personName: string;
  readonly reviewName: string;
  readonly effectiveDate: string;
  readonly currency: string;
  readonly currentPay: string;
  readonly newPay: string;
  /** Percent with two places. */
  readonly increasePercent: string | null;
  readonly jobTitle: string | null;
  /** The new Job of a promotion. */
  readonly newJobTitle: string | null;
  /** The range, only where the structure shares it with the person. */
  readonly range: { readonly min: string; readonly max: string } | null;
}

type Words = Readonly<Record<'title' | 'dear' | 'intro' | 'current' | 'next' | 'increase' | 'job' | 'newJob' | 'effective' | 'range' | 'closing', string>>;

const WORDS: Readonly<Record<string, Words>> = {
  'pt-br': {
    title: 'Carta de remuneração',
    dear: 'Prezado(a)',
    intro: 'Informamos o resultado da revisão salarial',
    current: 'Salário atual',
    next: 'Novo salário',
    increase: 'Aumento',
    job: 'Cargo',
    newJob: 'Novo cargo',
    effective: 'A partir de',
    range: 'Faixa salarial do seu cargo',
    closing: 'Converse com sua liderança em caso de dúvidas.',
  },
  'en': {
    title: 'Compensation letter',
    dear: 'Dear',
    intro: 'This is the outcome of the compensation review',
    current: 'Current pay',
    next: 'New pay',
    increase: 'Increase',
    job: 'Job',
    newJob: 'New job',
    effective: 'Effective from',
    range: 'Pay range of your job',
    closing: 'Talk to your manager if you have any question.',
  },
  'es': {
    title: 'Carta de remuneración',
    dear: 'Estimado(a)',
    intro: 'Le informamos el resultado de la revisión salarial',
    current: 'Salario actual',
    next: 'Nuevo salario',
    increase: 'Aumento',
    job: 'Puesto',
    newJob: 'Nuevo puesto',
    effective: 'A partir de',
    range: 'Banda salarial de su puesto',
    closing: 'Hable con su responsable si tiene alguna duda.',
  },
};

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** The letter as a whole HTML document in `locale` (`pt-br` when the locale has no words). */
export function renderLetter(content: LetterContent, locale: string, template?: { title: string; introduction: string; closing: string }): string {
  const words = WORDS[locale] ?? WORDS['pt-br']!;
  const money = (amount: string) => `${escape(content.currency)} ${escape(amount)}`;
  const title = escape(template?.title || words.title);
  const intro = template?.introduction ? escape(template.introduction) : `${escape(words.intro)} ${escape(content.reviewName)}.`;
  const lines = [
    '<!doctype html>',
    `<html lang="${escape(locale)}"><head><meta charset="utf-8"><title>${title}</title></head><body>`,
    `<h1>${title}</h1>`,
    `<p>${escape(words.dear)} ${escape(content.personName)},</p>`,
    `<p>${intro}</p>`,
    '<dl>',
  ];
  if (content.jobTitle) lines.push(`<dt>${escape(words.job)}</dt><dd>${escape(content.jobTitle)}</dd>`);
  if (content.newJobTitle) lines.push(`<dt>${escape(words.newJob)}</dt><dd>${escape(content.newJobTitle)}</dd>`);
  lines.push(`<dt>${escape(words.current)}</dt><dd>${money(content.currentPay)}</dd>`);
  lines.push(`<dt>${escape(words.next)}</dt><dd>${money(content.newPay)}</dd>`);
  if (content.increasePercent !== null) lines.push(`<dt>${escape(words.increase)}</dt><dd>${escape(content.increasePercent)}%</dd>`);
  lines.push(`<dt>${escape(words.effective)}</dt><dd>${escape(content.effectiveDate)}</dd>`);
  if (content.range) lines.push(`<dt>${escape(words.range)}</dt><dd>${money(content.range.min)} – ${money(content.range.max)}</dd>`);
  lines.push('</dl>', `<p>${escape(template?.closing || words.closing)}</p>`, '</body></html>');
  return lines.join('\n');
}
