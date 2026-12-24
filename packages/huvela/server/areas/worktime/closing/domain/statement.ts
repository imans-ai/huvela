/**
 * The Time Statement (pt: espelho de ponto): its model and its HTML, as pure functions.
 *
 * Per Time Sheet: employer and worker identification; the period and the payroll competence; per
 * day every mark with its Recorder's classification and its source (original, included,
 * disregarded, declared), every applied treatment with its reason and who made it, the expected and
 * worked time, the quantities and the findings; period quantities; the hour bank when one posts;
 * Carried Differences; the sheet version and the acknowledgement state. Coordinates, photos and
 * medical details never appear. While the sheet is open the view is labelled provisional; at closing
 * the HTML is stored as a Document version. "Seeing is not agreeing": the copy says so.
 */
import { STATEMENT_LABELS } from './labels';
import type { DayContent } from '../../results/domain/types';
import type { Instant } from '../../../../kernel/time';

export type MarkSource = 'original' | 'included' | 'disregarded' | 'declared' | 'pre_assigned' | 'predefined';

export interface StatementMark {
  readonly date: string;
  /** `HH:MM:SS` in the day's zone. */
  readonly time: string;
  readonly source: MarkSource;
  readonly recorder?: string | null;
  readonly recorderId?: string | null;
  /** The Recorder's classification code (`managerial`, `rep_c`) or `null`. */
  readonly classification: string | null;
  /** The reason code of an included, disregarded or declared mark. */
  readonly reason: string | null;
  readonly instant?: Instant;
  readonly direction?: 'in' | 'out';
}

export interface StatementTreatment {
  /** Who started it: `worker`, `manager` or `hr`. */
  readonly origin: string;
  readonly reason: string | null;
  readonly author?: string;
  readonly approver?: string | null;
}

export type StatementTimeline = Pick<DayContent, 'zone' | 'window' | 'orphans' | 'slices' | 'quantities' | 'completeness' | 'state'> & {
  readonly relationshipId: string;
  readonly date: string;
  readonly fresh: 'stored' | 'computed';
  readonly marks: readonly { readonly id: string; readonly at: string; readonly source: DayContent['marks'][number]['source'] | 'disregarded' }[];
  readonly derivedMarks: readonly [];
  readonly expected: null | {
    readonly state: string;
    readonly reason: string | null;
    readonly kind: string;
    readonly remainingSeconds: number;
    readonly segments: readonly { readonly kind: string; readonly from: string; readonly to: string }[];
    readonly excused: readonly { readonly from: string; readonly to: string }[];
  };
  readonly findings: readonly (DayContent['findings'][number] & {
    readonly acknowledged: false;
    readonly acknowledgeable: false;
  })[];
};

export interface StatementDay {
  readonly date: string;
  readonly marks: readonly StatementMark[];
  readonly treatments: readonly StatementTreatment[];
  readonly expectedSeconds: number | null;
  readonly workedSeconds: number | null;
  readonly quantities: Readonly<Record<string, number>>;
  readonly findings: readonly string[];
  /** Optional for snapshots issued before the inline timeline was added. */
  readonly timeline?: StatementTimeline | null;
}

export interface StatementReservation {
  readonly startsOn: string;
  readonly endsOn: string;
  readonly seconds: number;
  readonly state: 'active' | 'consumed';
  readonly sourceRef: string;
  readonly uncoveredSeconds: number;
}

export interface StatementBank {
  readonly balanceSeconds: number;
  readonly lots: readonly { readonly earnedOn: string; readonly expiresOn: string; readonly remainingSeconds: number }[];
  readonly movements: readonly { readonly postedOn: string; readonly kind: string; readonly seconds: number }[];
  readonly reservations?: readonly StatementReservation[];
}

export type StatementLocale = 'pt-br' | 'en' | 'es';

export interface StatementModel {
  readonly locale: StatementLocale;
  readonly provisional: boolean;
  readonly employer: { readonly name: string; readonly taxId: string | null };
  readonly worker: { readonly name: string; readonly registrationNumber: string | null };
  readonly period: { readonly from: string; readonly to: string; readonly competence: string | null };
  readonly sheetVersion: number | null;
  readonly response: string | null;
  readonly arrangements?: readonly {
    readonly from: string;
    readonly to: string;
    readonly schedule: string;
    readonly scheduleVersion: number;
    readonly controlMode: string;
    readonly controlBasis: StatementBasis | null;
    readonly regimeBasis: StatementBasis | null;
  }[];
  readonly authorisations?: readonly { readonly from: string; readonly to: string; readonly maxSeconds: number }[];
  readonly days: readonly StatementDay[];
  readonly totals: Readonly<Record<string, number>>;
  readonly bank: StatementBank | null;
  readonly carried: readonly { readonly originCompetence: string; readonly quantities: Readonly<Record<string, number>> }[];
}

interface StatementBasis {
  readonly kind: string;
  readonly ref: string;
  readonly reasonCode: string | null;
}

type Copy = Readonly<Record<string, string>>;

const EVIDENCE_COPY: Readonly<Record<StatementLocale, Copy>> = {
  'pt-br': {
    arrangement: 'Regime de jornada', control_basis: 'Base do controle', regime_basis: 'Base do regime',
    punch: 'Registro de marcações', exception: 'Registro por exceção', exempt: 'Sem controle de jornada',
    acceptance: 'Ciência ou aceite', document: 'Documento', agreement_clause: 'Cláusula de acordo coletivo',
    managerial: 'Gerencial', pre_assigned: 'pré-assinalada', predefined: 'predefinida',
    author: 'Autor', approver: 'Aprovador', authorisations: 'Autorizações de horas extras',
    reservations: 'Reservas', active: 'ativa', consumed: 'consumida', uncovered: 'Sem cobertura',
  },
  'en': {
    arrangement: 'Working-time arrangement', control_basis: 'Control basis', regime_basis: 'Schedule basis',
    punch: 'Punch recording', exception: 'Exception recording', exempt: 'Exempt from time control',
    acceptance: 'Acceptance', document: 'Document', agreement_clause: 'Collective agreement clause',
    managerial: 'Managerial', pre_assigned: 'pre-assigned', predefined: 'predefined',
    author: 'Author', approver: 'Approver', authorisations: 'Overtime authorisations',
    reservations: 'Reservations', active: 'active', consumed: 'consumed', uncovered: 'Uncovered',
  },
  'es': {
    arrangement: 'Régimen de jornada', control_basis: 'Base del control', regime_basis: 'Base del régimen',
    punch: 'Registro de marcaciones', exception: 'Registro por excepción', exempt: 'Exento de control horario',
    acceptance: 'Aceptación', document: 'Documento', agreement_clause: 'Cláusula de convenio colectivo',
    managerial: 'De gestión', pre_assigned: 'preasignada', predefined: 'predefinida',
    author: 'Autoría', approver: 'Aprobación', authorisations: 'Autorizaciones de horas extra',
    reservations: 'Reservas', active: 'activa', consumed: 'consumida', uncovered: 'Sin cobertura',
  },
};

const CLASSIFICATION_LABELS: Copy = { rep_c: 'REP-C', rep_a: 'REP-A', rep_p: 'REP-P' };

const COPY: Readonly<Record<StatementLocale, Copy>> = {
  'pt-br': {
    title: 'Espelho de ponto',
    provisional: 'Provisório: o período ainda está aberto e os valores podem mudar.',
    employer: 'Empregador',
    worker: 'Trabalhador',
    registration: 'Matrícula',
    period: 'Período',
    competence: 'Competência',
    version: 'Versão',
    response: 'Ciência do trabalhador',
    day: 'Dia',
    marks: 'Marcações',
    treatments: 'Tratamentos',
    expected: 'Previsto',
    worked: 'Trabalhado',
    quantities: 'Apuração',
    findings: 'Ocorrências',
    totals: 'Totais do período',
    bank: 'Banco de horas',
    balance: 'Saldo',
    lots: 'Lotes',
    movements: 'Movimentos',
    carried: 'Diferenças transportadas de períodos fechados',
    seeing: 'Dar ciência deste espelho confirma que você o viu; não significa concordar. Você pode contestar qualquer dia.',
    original: 'original',
    included: 'incluída',
    disregarded: 'desconsiderada',
    declared: 'declarada',
    worker_origin: 'pedido do trabalhador',
    manager_origin: 'pela chefia',
    hr_origin: 'pelo RH',
    none: 'Sem marcações',
    pending: 'pendente',
    acknowledged: 'ciente',
    contested: 'contestado',
    not_acknowledged: 'sem ciência',
  },
  'en': {
    title: 'Time statement',
    provisional: 'Provisional: the period is still open and the figures may change.',
    employer: 'Employer',
    worker: 'Worker',
    registration: 'Registration number',
    period: 'Period',
    competence: 'Payroll competence',
    version: 'Version',
    response: 'Worker acknowledgement',
    day: 'Day',
    marks: 'Marks',
    treatments: 'Treatments',
    expected: 'Expected',
    worked: 'Worked',
    quantities: 'Quantities',
    findings: 'Findings',
    totals: 'Period totals',
    bank: 'Hour bank',
    balance: 'Balance',
    lots: 'Lots',
    movements: 'Movements',
    carried: 'Differences carried from closed periods',
    seeing: 'Acknowledging this statement confirms you have seen it; it does not mean you agree. You can contest any day.',
    original: 'original',
    included: 'included',
    disregarded: 'disregarded',
    declared: 'declared',
    worker_origin: 'asked by the worker',
    manager_origin: 'by the manager',
    hr_origin: 'by HR',
    none: 'No marks',
    pending: 'pending',
    acknowledged: 'acknowledged',
    contested: 'contested',
    not_acknowledged: 'not acknowledged',
  },
  'es': {
    title: 'Registro de jornada',
    provisional: 'Provisional: el período sigue abierto y los valores pueden cambiar.',
    employer: 'Empleador',
    worker: 'Trabajador',
    registration: 'Matrícula',
    period: 'Período',
    competence: 'Competencia de nómina',
    version: 'Versión',
    response: 'Conformidad del trabajador',
    day: 'Día',
    marks: 'Marcaciones',
    treatments: 'Tratamientos',
    expected: 'Previsto',
    worked: 'Trabajado',
    quantities: 'Cómputo',
    findings: 'Incidencias',
    totals: 'Totales del período',
    bank: 'Banco de horas',
    balance: 'Saldo',
    lots: 'Lotes',
    movements: 'Movimientos',
    carried: 'Diferencias trasladadas de períodos cerrados',
    seeing: 'Dar conformidad a este registro confirma que lo ha visto; no significa estar de acuerdo. Puede impugnar cualquier día.',
    original: 'original',
    included: 'incluida',
    disregarded: 'descartada',
    declared: 'declarada',
    worker_origin: 'pedido por el trabajador',
    manager_origin: 'por la jefatura',
    hr_origin: 'por RR. HH.',
    none: 'Sin marcaciones',
    pending: 'pendiente',
    acknowledged: 'con conformidad',
    contested: 'impugnado',
    not_acknowledged: 'sin conformidad',
  },
};

/** The statement's locale for an Organization locale: Portuguese, Spanish, else English. */
export function statementLocale(locale: string | null | undefined): StatementLocale {
  const key = (locale ?? 'pt-br').toLowerCase();
  if (key.startsWith('pt')) return 'pt-br';
  if (key.startsWith('es')) return 'es';
  return 'en';
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Seconds as `h:mm` (negative with a sign), the statement's one duration format. */
export function hoursMinutes(seconds: number): string {
  const sign = seconds < 0 ? '-' : '';
  const total = Math.floor(Math.abs(seconds) / 60);
  return `${sign}${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const ORDER = [
  'expected', 'regular', 'overtime_band_1', 'overtime_band_2', 'overtime_rest_day', 'overtime_holiday', 'night_clock', 'night_converted_extra',
  'break_suppressed', 'standby', 'on_premises_standby', 'deficit', 'late', 'early_leave', 'excused', 'overtime_weekly', 'deficit_weekly', 'weekly_rest_lost_days',
];
/** Kinds the statement does not list as quantities: `worked` is its own column, `break_taken` is not owed. */
const HIDDEN = new Set(['worked', 'break_taken']);

function quantityRows(quantities: Readonly<Record<string, number>>): [string, number][] {
  const rank = (key: string) => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);
  return Object.keys(quantities)
    .filter(key => !HIDDEN.has(key) && (quantities[key] ?? 0) !== 0)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(key => [key, quantities[key] ?? 0]);
}

/** A quantity's value: days for the `*_days` kinds, `h:mm` otherwise. */
const valueOf = (key: string, value: number) => (key.endsWith('_days') ? String(value) : hoursMinutes(value));

/** The statement as a self-contained HTML document: escaped text, no script, no external resource. */
export function renderStatement(model: StatementModel): string {
  const c = { ...COPY[model.locale], ...EVIDENCE_COPY[model.locale] };
  const labels = STATEMENT_LABELS[model.locale];
  const t = (key: string) => escapeHtml(c[key] ?? key);
  const quantity = (key: string) => escapeHtml((labels.quantities as Readonly<Record<string, string>>)[key] ?? key);
  const finding = (key: string) => escapeHtml((labels.findings as Readonly<Record<string, string>>)[key] ?? key);
  const quantityList = (quantities: Readonly<Record<string, number>>) => quantityRows(quantities).map(([key, value]) => `${quantity(key)} ${valueOf(key, value)}`);
  const basis = (label: string, value: StatementBasis | null) => value
    ? ` · ${t(label)}: ${t(value.kind)} ${escapeHtml(value.ref)}${value.reasonCode ? ` (${escapeHtml(value.reasonCode)})` : ''}`
    : '';
  const arranged = (model.arrangements ?? []).map(item => `<li>${escapeHtml(item.from)} – ${escapeHtml(item.to)}: ${escapeHtml(item.schedule)} (${t('version')} ${item.scheduleVersion}) · ${t(item.controlMode)}${basis('control_basis', item.controlBasis)}${basis('regime_basis', item.regimeBasis)}</li>`).join('');
  const authorised = (model.authorisations ?? []).map(item => `<li>${escapeHtml(item.from)} – ${escapeHtml(item.to)}: ${hoursMinutes(item.maxSeconds)}</li>`).join('');
  const rows = model.days.map((day) => {
    const marks = day.marks.length === 0
      ? `<em>${t('none')}</em>`
      : day.marks.map((mark) => {
          const details = [t(mark.source)];
          if (mark.recorder) details.push(escapeHtml(mark.recorder));
          if (mark.classification) details.push(CLASSIFICATION_LABELS[mark.classification] ?? t(mark.classification));
          if (mark.reason) details.push(escapeHtml(mark.reason));
          return `${escapeHtml(`${mark.date === day.date ? '' : `${mark.date} `}${mark.time}`)} <small>(${details.join(' · ')})</small>`;
        }).join('<br>');
    const treatments = day.treatments.map(item => [
      `${t(`${item.origin}_origin`)}${item.reason ? `: ${escapeHtml(item.reason)}` : ''}`,
      item.author ? `${t('author')}: ${escapeHtml(item.author)}` : '',
      item.approver ? `${t('approver')}: ${escapeHtml(item.approver)}` : '',
    ].filter(Boolean).join(' · ')).join('<br>');
    return [
      '<tr>',
      `<td>${escapeHtml(day.date)}</td>`,
      `<td>${marks}</td>`,
      `<td>${treatments}</td>`,
      `<td>${day.expectedSeconds === null ? '' : hoursMinutes(day.expectedSeconds)}</td>`,
      `<td>${day.workedSeconds === null ? '' : hoursMinutes(day.workedSeconds)}</td>`,
      `<td>${quantityList(day.quantities).join('<br>')}</td>`,
      `<td>${day.findings.map(finding).join('<br>')}</td>`,
      '</tr>',
    ].join('');
  }).join('\n');
  const totals = quantityRows(model.totals).map(([key, value]) => `<tr><th>${quantity(key)}</th><td>${valueOf(key, value)}</td></tr>`).join('');
  const bank = model.bank === null
    ? ''
    : [
        `<h2>${t('bank')}</h2>`,
        `<p>${t('balance')}: <strong>${hoursMinutes(model.bank.balanceSeconds)}</strong></p>`,
        model.bank.lots.length === 0 ? '' : `<h3>${t('lots')}</h3><ul>${model.bank.lots.map(lot => `<li>${escapeHtml(lot.earnedOn)} → ${escapeHtml(lot.expiresOn)}: ${hoursMinutes(lot.remainingSeconds)}</li>`).join('')}</ul>`,
        model.bank.movements.length === 0 ? '' : `<h3>${t('movements')}</h3><ul>${model.bank.movements.map(entry => `<li>${escapeHtml(entry.postedOn)} ${escapeHtml(entry.kind)} ${hoursMinutes(entry.seconds)}</li>`).join('')}</ul>`,
        model.bank.reservations?.length ? `<h3>${t('reservations')}</h3><ul>${model.bank.reservations.map(item => `<li>${escapeHtml(item.startsOn)} – ${escapeHtml(item.endsOn)}: ${hoursMinutes(item.seconds)} · ${t(item.state)} (${escapeHtml(item.sourceRef)})${item.uncoveredSeconds > 0 ? ` · ${t('uncovered')}: ${hoursMinutes(item.uncoveredSeconds)}` : ''}</li>`).join('')}</ul>` : '',
      ].join('');
  const carried = model.carried.length === 0
    ? ''
    : `<h2>${t('carried')}</h2><ul>${model.carried.map(item => `<li>${escapeHtml(item.originCompetence)}: ${quantityList(item.quantities).join(', ')}</li>`).join('')}</ul>`;
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(model.locale)}">`,
    '<head><meta charset="utf-8">',
    `<title>${t('title')}</title>`,
    '<style>body{font-family:sans-serif;font-size:12px;margin:24px}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #ccc;padding:4px;vertical-align:top;text-align:left}.notice{border:1px solid #b45309;padding:8px;margin:8px 0}</style>',
    '</head><body>',
    `<h1>${t('title')}</h1>`,
    model.provisional ? `<p class="notice">${t('provisional')}</p>` : '',
    '<table>',
    `<tr><th>${t('employer')}</th><td>${escapeHtml(model.employer.name)}${model.employer.taxId ? ` · ${escapeHtml(model.employer.taxId)}` : ''}</td></tr>`,
    `<tr><th>${t('worker')}</th><td>${escapeHtml(model.worker.name)}${model.worker.registrationNumber ? ` · ${t('registration')} ${escapeHtml(model.worker.registrationNumber)}` : ''}</td></tr>`,
    `<tr><th>${t('period')}</th><td>${escapeHtml(model.period.from)} – ${escapeHtml(model.period.to)}${model.period.competence ? ` · ${t('competence')} ${escapeHtml(model.period.competence)}` : ''}</td></tr>`,
    model.sheetVersion === null ? '' : `<tr><th>${t('version')}</th><td>${model.sheetVersion}</td></tr>`,
    model.response === null ? '' : `<tr><th>${t('response')}</th><td>${t(model.response)}</td></tr>`,
    '</table>',
    arranged ? `<h2>${t('arrangement')}</h2><ul>${arranged}</ul>` : '',
    authorised ? `<h2>${t('authorisations')}</h2><ul>${authorised}</ul>` : '',
    `<table><thead><tr><th>${t('day')}</th><th>${t('marks')}</th><th>${t('treatments')}</th><th>${t('expected')}</th><th>${t('worked')}</th><th>${t('quantities')}</th><th>${t('findings')}</th></tr></thead><tbody>`,
    rows,
    '</tbody></table>',
    `<h2>${t('totals')}</h2><table>${totals}</table>`,
    bank,
    carried,
    `<p><em>${t('seeing')}</em></p>`,
    '</body></html>',
  ].join('\n');
}
