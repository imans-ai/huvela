/**
 * Brazil's legal minimum retention per retention rule (`privacy.retention-minima`, ADR 0011).
 *
 * Sources: the law or act each rule names in its `source`. Not legal advice: every entry awaits
 * validation by a labour, social-security and data-protection specialist, and its note carries what
 * could not be confirmed. A rule this dataset does not list is retained without end: the audit
 * and access logs, access control and questionnaires have no single legal period, so they are left
 * out on purpose until a documented policy exists.
 *
 * Shared rules (`labour.records`, `social_security.records`, `payroll.records`,
 * `occupational_health.*`, `privacy.incident_record`) are for the areas that will hold those
 * records; the kernel's own rules follow the records they explain.
 *
 * Version 2026.2 adds `agenda.records`, `assets.custody`, `assets.work_access`, `payroll.records`
 * and `obligations.records`. It has no `time-off.certificates`, so under it certificates are
 * retained: health documents have no legal period of their own. Version 2026.3 adds the
 * certificates.
 *
 * Version 2026.4 adds the people area's rules that end before the personnel record's:
 * `people.profile`, `people.emergency_contacts` and `people.self_identification`.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { RETENTION_MINIMA_DATASET, type RetentionMinimaContent } from '../../../kernel/privacy/ports';
import { br } from '../pack';

const LABOUR = 'CF, art. 7º, XXIX; CLT, art. 11 (prescrição trabalhista)';
const SOCIAL_SECURITY = 'Lei 8.212/1991, art. 32, §11';
const CONSERVATIVE_TEN_YEARS = 'Kept until social-security credits prescribe; ten years as a conservative policy, the numeric legal period is not verified (prazo legal numérico não verificado).';

/** Version 2026.1, as published: never edited (its hash would fail). */
const content2026v1: RetentionMinimaContent = {
  'labour.records': {
    months: 60,
    countedFrom: 'the end of the employment relationship',
    source: LABOUR,
    awaitingValidation: true,
    note: 'Five years of claims, filed up to two years after the end; the start of each claim depends on the record (termo inicial conforme o caso).',
  },
  'social_security.records': {
    months: 120,
    countedFrom: 'the period (competência) the record proves',
    source: SOCIAL_SECURITY,
    awaitingValidation: true,
    note: `${CONSERVATIVE_TEN_YEARS} The operational start is not verified (termo inicial operacional não verificado).`,
  },
  'occupational_health.medical_record': {
    months: 240,
    countedFrom: 'the end of the employment contract',
    source: 'NR-7 (prontuário médico individual)',
    awaitingValidation: true,
    note: null,
  },
  'occupational_health.risk_management': {
    months: 240,
    countedFrom: 'the issue or update of the document',
    source: 'NR-1, item 1.5.7.3.3.1',
    awaitingValidation: true,
    note: 'Check the start in the NR in force (detalhe de termo inicial: conferir NR vigente).',
  },
  'privacy.incident_record': {
    months: 60,
    countedFrom: 'the date of the record',
    source: 'Resolução CD/ANPD 15/2024, art. 10',
    awaitingValidation: true,
    note: 'A longer obligation or a dispute prevails.',
  },
  'structure.employer': {
    months: 120,
    countedFrom: 'the end of the Legal Entity\'s use',
    source: SOCIAL_SECURITY,
    awaitingValidation: true,
    note: `The employer is named by the social-security and labour records it filed. ${CONSERVATIVE_TEN_YEARS}`,
  },
  'periods.locks': {
    months: 120,
    countedFrom: 'the end of the closed period',
    source: `${SOCIAL_SECURITY}; ${LABOUR}`,
    awaitingValidation: true,
    note: `A lock explains closed payroll and time records, kept for the longest of their periods. ${CONSERVATIVE_TEN_YEARS}`,
  },
  'rules.company_policy': {
    months: 120,
    countedFrom: 'the end of the policy version',
    source: `${SOCIAL_SECURITY}; ${LABOUR}`,
    awaitingValidation: true,
    note: `Calculations pinned to a policy must be explained as long as their records are kept. ${CONSERVATIVE_TEN_YEARS}`,
  },
};

const TWO_YEARS_AFTER_END = 'CF, art. 7º, XXIX; CLT, art. 11 (two years to file a claim after the end)';

/** Version 2026.2: every rule of 2026.1 unchanged, plus agenda, assets, payroll and obligations. */
const content2026v2: RetentionMinimaContent = {
  ...content2026v1,
  'payroll.records': {
    months: 120,
    countedFrom: 'the end of the last employment relationship with the Legal Entity',
    source: `${SOCIAL_SECURITY}; ${LABOUR}`,
    awaitingValidation: true,
    note: `Payroll sheets, statements and their inputs prove both labour rights and social-security contributions (Lei 8.212/1991, art. 32, I), so they are kept for the longer of the two; counted from the end of the last relationship, never shorter than the personnel record. ${CONSERVATIVE_TEN_YEARS} The sources disagree between five and ten years.`,
  },
  'obligations.records': {
    months: 120,
    countedFrom: 'the later of the end of the employment relationship and the period (competência) the filing reports',
    source: `${SOCIAL_SECURITY}; ${LABOUR}`,
    awaitingValidation: true,
    note: `Obligations, filing revisions, responses and receipts (eSocial, FGTS and tax filings) prove the employer met its social-security and labour obligations; no law sets a period for the record as a whole. ${CONSERVATIVE_TEN_YEARS}`,
  },
  'agenda.records': {
    months: 60,
    countedFrom: 'the due date of the Agenda Item',
    source: LABOUR,
    awaitingValidation: true,
    note: 'No law sets a period for a calendar of deadlines and its marks of done or waived; five years is the product default, matched to the labour limitation period during which the marks may prove a deadline was met.',
  },
  'assets.custody': {
    months: 60,
    countedFrom: 'the Return of the equipment',
    source: LABOUR,
    awaitingValidation: true,
    note: 'Custody, Deliveries, Returns, Terms of Responsibility and occurrences may prove or defend a claim about a deduction for loss or damage (CLT, art. 462, §1º); five years after the Return is the product default, matched to the labour limitation period.',
  },
  'assets.work_access': {
    months: 24,
    countedFrom: 'the removal of the access',
    source: TWO_YEARS_AFTER_END,
    awaitingValidation: true,
    note: 'No law sets a period for records of accounts and access granted to a worker (logs have no single legal period); two years after removal is the product default, matched to the window to file a labour claim after the end.',
  },
};

/**
 * Version 2026.3: every rule of 2026.2 unchanged, and `time-off.certificates`, the rule for medical
 * certificate files: five years after the absence the certificate justifies ends, counted per
 * absence. Health documents have no legal period of their own, so the period is the product rule
 * for labour evidence (five years after it may be claimed) and awaits validation. The certificate
 * of a work accident goes with the Accident Report instead.
 */
const content2026v3: RetentionMinimaContent = {
  ...content2026v2,
  'time-off.certificates': {
    months: 60,
    countedFrom: 'the end of the absence the certificate justifies',
    source: LABOUR,
    awaitingValidation: true,
    note: 'No law sets a period for a medical certificate that justified an absence (prazo autônomo específico não verificado); five years after the absence ends is the product rule, matched to the labour limitation period during which the certificate may prove the absence was justified. The file is health data (LGPD, art. 11): kept no longer than that. A work accident\'s certificate follows the Accident Report.',
  },
};

const NO_LEGAL_PERIOD = 'LGPD, arts. 15 and 16 (end of processing once its purpose is met)';

/**
 * Version 2026.4: every rule of 2026.3 unchanged, and the people area's rules that end
 * before the personnel record's. No law sets a period for them, so the minimum is none and the
 * period is the product default, written in whole months (90 days as three, 30 as one).
 */
const content2026v4: RetentionMinimaContent = {
  ...content2026v3,
  'people.profile': {
    months: 0,
    defaultMonths: 3,
    countedFrom: 'the last day of the last employment relationship',
    source: NO_LEGAL_PERIOD,
    awaitingValidation: true,
    note: 'The profile and the Directory\'s opt-in fields are published by the person\'s choice; unpublished at the end of the last day and disposed 90 days later is the product default.',
  },
  'people.emergency_contacts': {
    months: 0,
    defaultMonths: 3,
    countedFrom: 'the last day of the last employment relationship',
    source: NO_LEGAL_PERIOD,
    awaitingValidation: true,
    note: 'A third party\'s name and phone, kept only to reach them while the person works; restricted at the end and disposed 90 days later is the product default.',
  },
  'people.self_identification': {
    months: 0,
    defaultMonths: 1,
    countedFrom: 'the withdrawal of consent, or the last day of the last employment relationship',
    source: 'LGPD, art. 8º, §5º (withdrawal of consent) and art. 16',
    awaitingValidation: true,
    note: 'Sensitive data given by consent (art. 11, I); disposed 30 days after withdrawal or after the end is the product default.',
  },
};

const content2026v5: RetentionMinimaContent = {
  ...content2026v4,
  'recruiting.pool': {
    months: 0,
    defaultMonths: 1,
    countedFrom: 'the expiry or withdrawal of pool consent',
    source: NO_LEGAL_PERIOD,
    awaitingValidation: false,
    note: 'No statutory period was identified for CVs. The default is a product policy, subject to Organization confirmation and specialist review.',
  },
};

export const brRetentionMinima = defineStatutoryDataset<RetentionMinimaContent>(br, {
  key: RETENTION_MINIMA_DATASET,
  labelKey: 'huvela.pack.br.privacy.datasets.retention_minima',
  versions: [
    {
      version: '2026.1',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Constituição Federal, art. 7º, XXIX', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
        { title: 'CLT, art. 11', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 8.212/1991, art. 32, §11', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'NR-1 and NR-7' },
        { title: 'Resolução CD/ANPD 15/2024, art. 10', url: 'https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html' },
      ],
      hash: 'sha256:11da186280433bec88c6ba63c2c39f0ebfad8eb4157335d68179b80d13133dff',
      content: content2026v1,
    },
    {
      // The kernel refuses two versions over the same dates published on one day, and the later
      // publication wins: 2026.1 was published on 2026-11-14, so this correction carries the next day.
      version: '2026.2',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-15',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Constituição Federal, art. 7º, XXIX', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
        { title: 'CLT, arts. 11 and 462', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 8.212/1991, art. 32, I and §11', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'NR-1 and NR-7' },
        { title: 'Resolução CD/ANPD 15/2024, art. 10', url: 'https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html' },
      ],
      hash: 'sha256:46ea41562f49466e90540aff90cb101360f2131262c0f7bc500d61502d42c26c',
      content: content2026v2,
    },
    {
      version: '2026.3',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-16',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Constituição Federal, art. 7º, XXIX', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
        { title: 'CLT, arts. 11 and 462', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 8.212/1991, art. 32, I and §11', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'Lei 13.709/2018 (LGPD), art. 11', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm' },
        { title: 'NR-1 and NR-7' },
        { title: 'Resolução CD/ANPD 15/2024, art. 10', url: 'https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html' },
      ],
      hash: 'sha256:c83753c128a814a47bf5e37dc58ad88b0c67420e0ea2f62d51d4367be0f6ebd5',
      content: content2026v3,
    },
    {
      version: '2026.4',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-17',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Constituição Federal, art. 7º, XXIX', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
        { title: 'CLT, arts. 11 and 462', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 8.212/1991, art. 32, I and §11', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8212cons.htm' },
        { title: 'Lei 13.709/2018 (LGPD), arts. 8, 11, 15 and 16', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm' },
        { title: 'NR-1 and NR-7' },
        { title: 'Resolução CD/ANPD 15/2024, art. 10', url: 'https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html' },
      ],
      hash: 'sha256:4724c40e1948feccc44317e236d41711188dc636501e19a475a7880f20e43e9f',
      content: content2026v4,
    },
    {
      version: '2026.5',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-18',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'Lei 13.709/2018 (LGPD), arts. 15 and 16', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm' }],
      hash: 'sha256:7c0474cd067b2a934ce57fd321dcc5d88e8f6444e46f2a7f65573310b454345d',
      content: content2026v5,
    },
  ],
});
