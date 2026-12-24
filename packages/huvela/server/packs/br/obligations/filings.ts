/**
 * The Brazil Country Pack's implementation of the `obligations.filings` port (ADR 0053): the
 * eSocial event types the register knows, the layout in force on a fact date, Fact Notice builders,
 * predecessors and a first reading of rejection messages.
 *
 * NOT LEGAL ADVICE, and not an official payload. A Fact Notice lists the facts Huvela holds that an
 * event needs, for whoever files (the external processor by default), under neutral field names
 * with their sources: the S-1.3 tag names and domain-table codes (Tabelas 01, 18, 19) are not
 * shipped until a specialist validates the field lists behind each Fact Notice and the predecessor
 * rules. Event codes are the eSocial ones. The layout is recorded as S-1.3 up to NT 07/2026 rev.
 * 20/10/2026 with its production phases; a later note was not found (not verified), so a fact date
 * beyond the dataset's coverage keeps a requirement in draft.
 *
 * Predecessors: the table events S-1000, S-1005, S-1010 and S-1020 before any
 * worker event; S-2200 before S-2205, S-2206, S-2230, S-2298 and S-2299; S-2300 before S-2306 and
 * S-2399. A predecessor filed outside Huvela is known only through an External Filing Record.
 */
import {
  type EventTypeInfo, type FactNotice, type FilingFacts, type NoticeField, type ObligationFilingsPort, obligationFilingsPort,
} from '../../../areas/obligations/ports';
import { defineStatutoryDataset, implementPort, readDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

const label = (code: string) => `huvela.pack.br.obligations.events.${code.replace('-', '').toLowerCase()}`;

const EVENT_TYPES: readonly EventTypeInfo[] = [
  { code: 'S-1000', family: 'tables', labelKey: label('S-1000'), builder: false },
  { code: 'S-1005', family: 'tables', labelKey: label('S-1005'), builder: false },
  { code: 'S-1010', family: 'tables', labelKey: label('S-1010'), builder: false },
  { code: 'S-1020', family: 'tables', labelKey: label('S-1020'), builder: false },
  { code: 'S-1070', family: 'tables', labelKey: label('S-1070'), builder: false },
  { code: 'S-2190', family: 'non_periodic', labelKey: label('S-2190'), builder: true },
  { code: 'S-2200', family: 'non_periodic', labelKey: label('S-2200'), builder: true },
  { code: 'S-2205', family: 'non_periodic', labelKey: label('S-2205'), builder: true },
  { code: 'S-2206', family: 'non_periodic', labelKey: label('S-2206'), builder: true },
  { code: 'S-2230', family: 'non_periodic', labelKey: label('S-2230'), builder: true },
  { code: 'S-2298', family: 'non_periodic', labelKey: label('S-2298'), builder: true },
  { code: 'S-2299', family: 'non_periodic', labelKey: label('S-2299'), builder: true },
  { code: 'S-2300', family: 'non_periodic', labelKey: label('S-2300'), builder: true },
  { code: 'S-2306', family: 'non_periodic', labelKey: label('S-2306'), builder: true },
  { code: 'S-2399', family: 'non_periodic', labelKey: label('S-2399'), builder: true },
  { code: 'S-2210', family: 'sst', labelKey: label('S-2210'), builder: false },
  { code: 'S-2220', family: 'sst', labelKey: label('S-2220'), builder: true },
  { code: 'S-2240', family: 'sst', labelKey: label('S-2240'), builder: true },
  { code: 'S-1200', family: 'periodic', labelKey: label('S-1200'), builder: false },
  { code: 'S-1210', family: 'periodic', labelKey: label('S-1210'), builder: false },
  { code: 'S-1298', family: 'periodic', labelKey: label('S-1298'), builder: false },
  { code: 'S-1299', family: 'periodic', labelKey: label('S-1299'), builder: true },
];

const TABLES = ['S-1000', 'S-1005', 'S-1010', 'S-1020'] as const;

const PREDECESSORS: Readonly<Record<string, readonly string[]>> = {
  'S-2190': ['S-1000'],
  'S-2200': [...TABLES],
  'S-2205': ['S-2200'],
  'S-2206': ['S-2200'],
  'S-2220': ['S-2200'],
  'S-2240': ['S-2200'],
  'S-2230': ['S-2200'],
  'S-2298': ['S-2200'],
  'S-2299': ['S-2200'],
  'S-2300': [...TABLES],
  'S-2306': ['S-2300'],
  'S-2399': ['S-2300'],
  'S-1299': ['S-1000'],
};

/**
 * The layout the pack was built against, as a dataset so a fact date beyond its coverage is stale.
 * One version from 2024: the earlier S-1.3 phases are not told apart (not verified); `productionFrom`
 * records when that phase went into production.
 */
type LayoutContent = { readonly layout: string; readonly technicalNote: string; readonly productionFrom: string };

export const brLayoutDataset = defineStatutoryDataset<LayoutContent>(br, {
  key: 'obligations.layout',
  labelKey: 'huvela.pack.br.obligations.datasets.layout',
  versions: [
    {
      version: '2026.1',
      validFrom: '2024-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-06-30',
      incomplete: 'huvela.pack.br.obligations.notes.layout_incomplete',
      sources: [{ title: 'Nota Técnica S-1.3 nº 07/2026 (rev. 20/10/2026)', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/nota-tecnica-s-1-3-07-2026-rev-20-10-2026.pdf' }],
      hash: 'sha256:40d7c38739af4cf4f730fbcf9ebc03b96cd0331530f5256b1ac44bca76c2f243',
      content: { layout: 'S-1.3', technicalNote: 'NT 07/2026 rev. 20/10/2026', productionFrom: '2026-10-26' },
    },
  ],
});

const field = (name: string, value: string | null | undefined, source: string, required: boolean): NoticeField => ({
  dataClass: source === 'pay.base_pay' ? 'compensation' : name.startsWith('worker.') && name !== 'worker.registration' ? 'personal_identity' : 'employment',
  field: name,
  labelKey: `huvela.pack.br.obligations.fields.${name.replace('.', '_')}`,
  value: value === undefined || value === null || value === '' ? null : value,
  source,
  required,
});

const text = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

/** The fields every worker event names. */
function workerFields(facts: FilingFacts): NoticeField[] {
  return [
    field('employer.tax_id', facts.legalEntity.taxId, 'structure.legal_entity', true),
    field('worker.cpf', facts.person?.identifiers.cpf ?? null, 'people.identifiers', true),
    field('worker.name', facts.person?.legalName ?? null, 'people.civil_identity', false),
    field('worker.registration', facts.registrationNumber, 'people.relationship', true),
  ];
}

function contractFields(facts: FilingFacts, required: boolean): NoticeField[] {
  const terms = facts.groups.contract_terms ?? {};
  return [
    field('contract.category', text(terms.workerCategory), 'people.contract_terms', required),
    field('contract.type', text(terms.contractType), 'people.contract_terms', required),
    field('contract.planned_end', text(terms.plannedEnd), 'people.contract_terms', false),
    field('contract.weekly_hours', text(terms.weeklyHours), 'people.contract_terms', false),
    field('contract.salary', facts.basePay?.amount ?? null, 'pay.base_pay', required),
    field('contract.salary_unit', facts.basePay?.payUnit ?? null, 'pay.base_pay', required),
  ];
}

function build(facts: FilingFacts): FactNotice | null {
  const date = String(facts.factDate);
  let fields: NoticeField[];
  const notes: string[] = [];
  switch (facts.eventType) {
    case 'S-2190':
      fields = [...workerFields(facts), field('worker.birth_date', text(facts.person?.birthDate), 'people.civil_identity', true), field('admission.date', date, 'people.relationship', true)];
      break;
    case 'S-2200':
    case 'S-2300':
      fields = [
        ...workerFields(facts),
        field('worker.birth_date', text(facts.person?.birthDate), 'people.civil_identity', true),
        field('admission.date', date, 'people.relationship', true),
        ...contractFields(facts, facts.eventType === 'S-2200'),
      ];
      notes.push('huvela.pack.br.obligations.notes.address_dependants_by_filer');
      break;
    case 'S-2205':
      fields = [...workerFields(facts), field('change.date', date, 'people.personal_data', true), field('change.group', text(facts.params.fieldGroup), 'people.personal_data', true)];
      notes.push('huvela.pack.br.obligations.notes.changed_values_in_record');
      break;
    case 'S-2206':
    case 'S-2306':
      fields = [...workerFields(facts), field('change.date', date, 'people.movement', true), ...contractFields(facts, false)];
      break;
    case 'S-2230':
      fields = [...workerFields(facts), field('leave.start', date, 'time_off.leave', true), field('leave.category', text(facts.params.category), 'time_off.leave', true)];
      notes.push('huvela.pack.br.obligations.notes.no_diagnosis');
      break;
    case 'S-2298':
      fields = [...workerFields(facts), field('reinstatement.date', date, 'people.movement', true)];
      break;
    case 'S-2299':
    case 'S-2399':
      fields = [...workerFields(facts), field('termination.date', date, 'people.relationship', true), field('termination.reason', text(facts.params.reasonCode), 'people.movement', true)];
      notes.push('huvela.pack.br.obligations.notes.remuneration_by_processor');
      break;
    case 'S-1299':
      fields = [field('employer.tax_id', facts.legalEntity.taxId, 'structure.legal_entity', true), field('period.reference', text(facts.params.period), 'obligations.period', true)];
      notes.push('huvela.pack.br.obligations.notes.periodic_by_processor');
      break;
    default:
      return null;
  }
  const missing = fields.filter(item => item.required && item.value === null).map(item => item.field);
  return { eventType: facts.eventType, layout: 'S-1.3', fields, missing, notes };
}

const filings: ObligationFilingsPort = {
  eventTypes: EVENT_TYPES,
  layout(date) {
    const found = readDataset(brLayoutDataset, date);
    if (found.status === 'found') return { status: 'found', layout: `${found.content.layout} (${found.content.technicalNote})`, pin: found.pin };
    if (found.status === 'stale_dataset') return { status: 'stale', coverageUntil: found.coverageUntil };
    // Before the version the pack was built against: kept in draft, like a date beyond coverage.
    return { status: 'stale', coverageUntil: date };
  },
  build,
  predecessors: eventType => PREDECESSORS[eventType] ?? [],
  classifyRejection(messages) {
    const all = messages.map(item => item.text.toLowerCase()).join(' ');
    if (/recibo|duplic/.test(all)) return 'duplicate';
    if (/fechad|reabertura/.test(all)) return 'period_closed';
    if (/inexistente|não encontrad|nao encontrad|anterior/.test(all)) return 'predecessor';
    if (messages.length > 0) return 'data';
    return 'other';
  },
};

/** Brazilian Fact Notices (no official payload, no transmission). */
export const brObligationFilings = implementPort(br, obligationFilingsPort, filings, {
  level: 'partial',
  notes: ['huvela.pack.br.obligations.notes.fact_notices_only'],
});
