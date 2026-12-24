/**
 * The `br` Country Pack's Brazilian vacation: the Entitlement Regimes `br.clt_vacation` and
 * `br.intern_recess` on the `time-off.regimes` port, the checks, settlement and windows on the
 * `time-off.vacation` port, the precedence of the vacation Rule Parameters, and the two Statutory
 * Datasets they read. Registered from the `programming` group's composition part.
 *
 * Every rule lives in `./vacation/`, as pure functions of the dataset in force on the date asked:
 * the acquisition replay (`acquisition.ts`), the checks at their fixed levels (`checks.ts`), the
 * termination reading and the windows (`settlement.ts`) and the parameters (`precedence.ts`). The
 * golden cases are data in `./cases/`, each citing the law and the dataset version; what a
 * specialist must confirm is in `./vacation/needs-validation.ts`. Not legal advice.
 */
import {
  type EntitlementRegimes, type RegimeEvaluation, type RegimeInput, type VacationRules, entitlementRegimesPort, vacationAlertLeadDaysParameter,
  vacationExtraDaysParameter, vacationNoticeDaysParameter, vacationRulesPort, vacationStartRestrictedDaysParameter,
} from '../../../areas/time-off/ports';
import { type DatasetPin, defineStatutoryDataset, implementPort, readDataset } from '../../../kernel/country/ports';
import { implementRuleParameter } from '../../../kernel/rules/ports';
import type { LocalDate } from '../../../kernel/time';
import { br } from '../pack';
import { EXTRA_DAYS_PARAMETER, bandDays, evaluateCltVacation, evaluateInternRecess } from './vacation/acquisition';
import { reviewCltProgramming, reviewInternRecess } from './vacation/checks';
import { BR_CLT_VACATION_2017, BR_INTERN_RECESS_2008, type BrCltVacationRules, type BrInternRecessRules } from './vacation/content';
import { renderChoicesAgreement, renderNotice } from './vacation/documents';
import { policyOnly, statutoryOf, upOnly } from './vacation/precedence';
import { checkOpeningRow, cltWindows, recessWindows, settleCltVacation, settleInternRecess, thirteenthAdvanceWindow } from './vacation/settlement';

export const CLT_VACATION = 'br.clt_vacation';
export const INTERN_RECESS = 'br.intern_recess';

const VACATION_SOURCES = [
  { title: 'Decreto-Lei 5.452/1943 (CLT), arts. 129 a 153, compilado; obtido em 2026-11-14', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
  { title: 'Lei 4.749/1965, art. 2º, §2º (adiantamento do 13º com as férias)', url: 'https://www.planalto.gov.br/ccivil_03/leis/l4749.htm' },
  { title: 'Lei 8.213/1991, art. 60, §3º (primeiros quinze dias pagos pela empresa)', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8213cons.htm' },
  { title: 'eSocial, Tabela 01 - Categorias de Trabalhadores (leiaute S-1.3)', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica' },
];

/** `time-off.clt-vacation`: the CLT vacation figures since Lei 13.467/2017 took effect. */
export const brCltVacationDataset = defineStatutoryDataset<BrCltVacationRules>(br, {
  key: 'time-off.clt-vacation',
  labelKey: 'huvela.pack.br.time_off.vacation.datasets.clt_vacation',
  versions: [
    {
      version: '2017.1',
      validFrom: '2017-11-11',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: VACATION_SOURCES,
      hash: 'sha256:ec74cedc46798a6c5bc71076f4ec77efc798ad8cbf1edf65878312a427eb19c5',
      content: BR_CLT_VACATION_2017,
    },
  ],
});

/** `time-off.intern-recess`: the intern's recess since Lei 11.788/2008. */
export const brInternRecessDataset = defineStatutoryDataset<BrInternRecessRules>(br, {
  key: 'time-off.intern-recess',
  labelKey: 'huvela.pack.br.time_off.vacation.datasets.intern_recess',
  versions: [
    {
      version: '2008.1',
      validFrom: '2008-09-26',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'Lei 11.788/2008, art. 13; obtido em 2026-11-14', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11788.htm' }],
      hash: 'sha256:9e73faa6682b263edd00756b94639a64fe5d340380fafa32924cdacf7300a4bb',
      content: BR_INTERN_RECESS_2008,
    },
  ],
});

export const brVacationDatasets = [brCltVacationDataset, brInternRecessDataset];

type Reading<T> = { status: 'found'; content: T; pin: DatasetPin } | { status: 'stale_dataset'; key: string; coverageUntil: LocalDate } | { status: 'unsupported' };

function cltOn(on: LocalDate): Reading<BrCltVacationRules> {
  const found = readDataset(brCltVacationDataset, on);
  if (found.status === 'found') return { status: 'found', content: found.content, pin: found.pin };
  if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
  return { status: 'unsupported' };
}

function recessOn(on: LocalDate): Reading<BrInternRecessRules> {
  const found = readDataset(brInternRecessDataset, on);
  if (found.status === 'found') return { status: 'found', content: found.content, pin: found.pin };
  if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
  return { status: 'unsupported' };
}

const REASON = 'huvela.pack.br.time_off.vacation.reasons';

// ---------------------------------------------------------------------------------------------
// time-off.regimes

/** Whether a relationship is covered by the CLT regime: employees, but not domestic or intermittent ones. */
function cltCovers(relationship: { readonly kind: string; readonly category: string }): 'supported' | 'unsupported' {
  if (relationship.kind !== 'employee') return 'unsupported';
  return BR_CLT_VACATION_2017.categories.unsupported.includes(relationship.category) ? 'unsupported' : 'supported';
}

function evaluate(code: string, input: RegimeInput): RegimeEvaluation {
  if (code === CLT_VACATION) {
    if (cltCovers(input.relationship) === 'unsupported') return { status: 'unsupported', reasonKey: `${REASON}.category_unsupported` };
    const rules = cltOn(input.asOf);
    if (rules.status === 'stale_dataset') return { status: 'needs_review', reasonKey: `${REASON}.stale_dataset`, periods: [], pins: [] };
    if (rules.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
    return evaluateCltVacation(rules.content, input, [rules.pin]);
  }
  if (code === INTERN_RECESS) {
    if (input.relationship.kind !== 'intern') return { status: 'unsupported', reasonKey: `${REASON}.category_unsupported` };
    const rules = recessOn(input.asOf);
    if (rules.status === 'stale_dataset') return { status: 'needs_review', reasonKey: `${REASON}.stale_dataset`, periods: [], pins: [] };
    if (rules.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
    return evaluateInternRecess(rules.content, input, [rules.pin]);
  }
  return { status: 'unsupported', reasonKey: `${REASON}.unknown_regime` };
}

const regimes: EntitlementRegimes = {
  regimes: [
    {
      code: CLT_VACATION,
      labelKey: 'huvela.pack.br.time_off.vacation.regimes.clt_vacation.label',
      absenceTypeCode: 'br.vacation',
      unit: 'calendar_days',
      parameters: [EXTRA_DAYS_PARAMETER],
      covers: cltCovers,
    },
    {
      code: INTERN_RECESS,
      labelKey: 'huvela.pack.br.time_off.vacation.regimes.intern_recess.label',
      absenceTypeCode: 'br.intern_recess',
      unit: 'calendar_days',
      parameters: [],
      covers: relationship => (relationship.kind === 'intern' ? 'supported' : 'unsupported'),
    },
  ],
  evaluate,
};

export const brEntitlementRegimes = implementPort(br, entitlementRegimesPort, regimes, {
  from: '2017-11-11',
  level: 'partial',
  notes: ['huvela.pack.br.time_off.vacation.capability.domestic_intermittent'],
});

// ---------------------------------------------------------------------------------------------
// time-off.vacation

const rules: VacationRules = {
  regimes: [CLT_VACATION, INTERN_RECESS],
  review(input) {
    const firstStart = input.periods.map(period => period.startsOn).sort()[0] ?? input.decidedOn;
    if (input.regimeCode === INTERN_RECESS) {
      const found = recessOn(firstStart);
      if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
      if (found.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
      return reviewInternRecess(found.content, input, [found.pin]);
    }
    if (input.regimeCode !== CLT_VACATION) return { status: 'unsupported', reasonKey: `${REASON}.unknown_regime` };
    const found = cltOn(firstStart);
    if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
    if (found.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
    return reviewCltProgramming(found.content, input, [found.pin]);
  },
  settle(input) {
    if (input.regimeCode === INTERN_RECESS) {
      const found = recessOn(input.legalEnd);
      if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
      if (found.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
      return settleInternRecess(found.content, input, [found.pin]);
    }
    if (input.regimeCode !== CLT_VACATION) return { status: 'unsupported', reasonKey: `${REASON}.unknown_regime` };
    const found = cltOn(input.legalEnd);
    if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
    if (found.status !== 'found') return { status: 'unsupported', reasonKey: `${REASON}.no_dataset` };
    return settleCltVacation(found.content, input, [found.pin]);
  },
  windows(input) {
    if (input.regimeCode === INTERN_RECESS) {
      const found = recessOn(input.on);
      return found.status === 'found' ? recessWindows([found.pin]) : { status: found.status === 'stale_dataset' ? 'stale_dataset' : 'unsupported' };
    }
    if (input.regimeCode !== CLT_VACATION) return { status: 'unsupported' };
    const found = cltOn(input.on);
    return found.status === 'found' ? cltWindows(found.content, input.earnTo, input.entitledDays, [found.pin]) : { status: found.status === 'stale_dataset' ? 'stale_dataset' : 'unsupported' };
  },
  thirteenthAdvance(input) {
    const found = cltOn(input.on);
    return found.status === 'found' ? thirteenthAdvanceWindow(found.content, input.year, input.on, [found.pin]) : null;
  },
  notice(input) {
    const found = cltOn(input.noticeOn);
    return renderNotice(found.status === 'found' ? found.content : BR_CLT_VACATION_2017, input);
  },
  choicesAgreement(input) {
    const found = cltOn(input.noticeOn);
    return renderChoicesAgreement(found.status === 'found' ? found.content : BR_CLT_VACATION_2017, input);
  },
  checkOpening(row) {
    const found = cltOn(row.cutoverDate);
    if (found.status !== 'found') return [{ column: null, code: `${REASON}.no_dataset` }];
    return checkOpeningRow(found.content, row, row.regimeCode === INTERN_RECESS);
  },
  openingReduction(input) {
    if (input.regimeCode !== CLT_VACATION) return 0;
    const found = cltOn(input.on);
    if (found.status !== 'found') return 0;
    return bandDays(found.content, input.unjustifiedAbsences) - bandDays(found.content, 0);
  },
};

export const brVacationRules = implementPort(br, vacationRulesPort, rules, { from: '2017-11-11', level: 'partial', notes: ['huvela.pack.br.time_off.vacation.capability.domestic_intermittent'] });

// ---------------------------------------------------------------------------------------------
// Rule Parameters

export const brVacationParameters = [
  implementRuleParameter(br, vacationNoticeDaysParameter, {
    dataset: brCltVacationDataset,
    statutory: statutoryOf(content => ({ value: content.notice.days, reference: content.notice.reference })),
    precedence: upOnly(content => ({ value: content.notice.days, reference: content.notice.reference })),
  }),
  implementRuleParameter(br, vacationExtraDaysParameter, {
    dataset: brCltVacationDataset,
    statutory: content => ({ value: 0, reference: content.bands.reference }),
    precedence: upOnly(content => ({ value: 0, reference: content.bands.reference })),
  }),
  implementRuleParameter(br, vacationStartRestrictedDaysParameter, {
    dataset: brCltVacationDataset,
    statutory: statutoryOf(content => ({ value: content.startRestriction.daysBefore, reference: content.startRestriction.reference })),
    precedence: upOnly(content => ({ value: content.startRestriction.daysBefore, reference: content.startRestriction.reference })),
  }),
  implementRuleParameter(br, vacationAlertLeadDaysParameter, { precedence: policyOnly }),
];

/** For the golden cases: the dataset version a case cites must be one of these. */
export const BR_VACATION_DATASET_VERSIONS = { 'time-off.clt-vacation': ['2017.1'], 'time-off.intern-recess': ['2008.1'] } as const;
