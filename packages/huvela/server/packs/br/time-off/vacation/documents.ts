/**
 * The Brazilian vacation documents (ADR 0034), rendered as escaped HTML: the vacation notice (aviso
 * de férias, CLT art. 135), written and given against acknowledgement 30 days before, and the
 * agreement to the worker's legal choices (the split of art. 134 §1º, the cash-out of art. 143, a
 * notice shorter than art. 135 asks). Neither carries an amount: the receipt and the pay are
 * payroll's. The wording is the pack's, in Portuguese, the language of the country's labour
 * records. Not legal advice (needs-validation: br.time-off.vacation-acknowledgement).
 */
import type { RenderedDocument, VacationDocumentFacts } from '../../../../areas/time-off/ports';
import type { LocalDate } from '../../../../kernel/time';
import type { BrCltVacationRules } from './content';

const escape = (text: string) => text
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll('\'', '&#39;');

/** `2026-12-07` as `07/12/2026`. */
const brDate = (date: LocalDate) => {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
};

const page = (title: string, body: string) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escape(title)}</title></head><body>${body}</body></html>`;

function periodsList(input: VacationDocumentFacts): string {
  const items = input.periods.map((period, index) =>
    `<li>${escape(`${index + 1}º período: de ${brDate(period.startsOn)} a ${brDate(period.endsOn)} (${period.days} dias corridos)`)}</li>`);
  return `<ol>${items.join('')}</ol>`;
}

const fileDate = (date: LocalDate) => date.replaceAll('-', '');

export function renderNotice(rules: BrCltVacationRules, input: VacationDocumentFacts): RenderedDocument {
  const title = 'Aviso de férias';
  const worker = input.registrationNumber ? `${input.personName} (matrícula ${input.registrationNumber})` : input.personName;
  const lines = [
    `<h1>${escape(title)}</h1>`,
    `<p>${escape(`${input.employerName} comunica a ${worker} a concessão das férias abaixo (${rules.notice.reference}).`)}</p>`,
  ];
  if (input.acquisition) {
    lines.push(`<p>${escape(`Período aquisitivo: de ${brDate(input.acquisition.from)} a ${brDate(input.acquisition.to)}.`)}</p>`);
  }
  lines.push(periodsList(input));
  lines.push(`<p>${escape(`Retorno ao trabalho em ${brDate(input.returnOn)}.`)}</p>`);
  if (input.soldDays > 0) {
    lines.push(`<p>${escape(`Abono pecuniário: ${input.soldDays} dias convertidos a pedido do empregado (${rules.cashOut.reference}), pagos com o ${input.soldWithPeriod}º período.`)}</p>`);
  }
  if (input.thirteenthAdvance) {
    lines.push(`<p>${escape(`Adiantamento da primeira parcela do 13º salário com as férias, conforme requerido em janeiro (${rules.thirteenthAdvance.reference}).`)}</p>`);
  }
  lines.push(`<p>${escape(`Data do aviso: ${brDate(input.noticeOn)}.`)}</p>`);
  lines.push(`<p>${escape('Ciente: ______________________________')}</p>`);
  return { title, fileName: `aviso-de-ferias-${fileDate(input.periods[0]?.startsOn ?? input.noticeOn)}.html`, html: page(title, lines.join('')) };
}

export function renderChoicesAgreement(rules: BrCltVacationRules, input: VacationDocumentFacts): RenderedDocument {
  const title = 'Concordância com a programação de férias';
  const lines = [`<h1>${escape(title)}</h1>`, `<p>${escape(`Eu, ${input.personName}, declaro estar de acordo com a programação abaixo, junto a ${input.employerName}:`)}</p>`, periodsList(input)];
  if (input.choices.includes('split')) {
    lines.push(`<p>${escape(`Concordo com o fracionamento das férias nos períodos acima (${rules.split.reference}).`)}</p>`);
  }
  if (input.choices.includes('cash_out')) {
    lines.push(`<p>${escape(`Requeiro a conversão de ${input.soldDays} dias em abono pecuniário (${rules.cashOut.reference}).`)}</p>`);
  }
  if (input.choices.includes('short_notice')) {
    lines.push(`<p>${escape(`Concordo em receber o aviso de férias em ${brDate(input.noticeOn)}, com antecedência menor que a prevista em lei (${rules.notice.reference}).`)}</p>`);
  }
  return { title, fileName: `concordancia-ferias-${fileDate(input.periods[0]?.startsOn ?? input.noticeOn)}.html`, html: page(title, lines.join('')) };
}
