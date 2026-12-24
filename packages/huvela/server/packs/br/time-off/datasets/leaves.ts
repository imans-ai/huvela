/**
 * The `br` Country Pack's Statutory Datasets of the time-off leaves: the numbers the leave rules
 * read, by the date of the fact, never typed into code.
 *
 * - `time-off.parental-durations`: maternity, adoption, miscarriage and stillbirth days, the
 *   Empresa Cidadã extensions, the maternity start window, the hospitalisation threshold and the
 *   paternity days, one version per period of the Lei 15.371/2026 transition (5 days until
 *   2026-12-31, then 10, 15 and 20, the last conditional on the fiscal target).
 * - `time-off.leave-rules`: the employer-paid days of a sickness, the 60-day aggregation window, the
 *   return-exam threshold, the protection windows and the justified absences of CLT art. 473 with
 *   their statutory durations, caps and effects.
 * - `time-off.leave-motives`: the eSocial Tabela 18 motive codes of the stretches of a leave that
 *   are reported under a motive of their own (the maternity extensions 18, 35 and 43; adoption 20
 *   and the rest after a non-criminal abortion 19, recorded under the maternity type). The motive
 *   of the leave itself is the Absence Type's (`time-off.absence-types`). The paternity variants of
 *   2027 (47 to 52) are not here yet, so the version is marked incomplete.
 *
 * Sources: CLT, Lei 8.213/1991, Lei 11.770/2008, Lei 15.156/2025 (the Zika extension is 60 days),
 * Lei 15.371/2026 and ADI 6.327 (hospitalisation). Each parental value names its source in the
 * version's `citations`; the versions
 * are marked incomplete because the hospitalisation threshold and the extra third for a child with
 * a disability are unverified (needs-validation: br.time-off.parental-transition,
 * needs-validation: br.time-off.hospitalisation-threshold). Not legal advice; each point that
 * could not be verified is raised as `needs_review` by the rules that read it. A later act is
 * a new version, never an edit of a published one.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';

/** The maternity part of a parental-durations version (days are calendar days). */
export type MaternityDurations = {
  readonly birthDays: number;
  readonly startWindowBeforeBirthDays: number;
  readonly miscarriageDays: number;
  readonly stillbirthDays: number;
  readonly adoptionDays: number;
  /** Empresa Cidadã (Lei 11.770/2008). */
  readonly extensionDays: number;
  /** Lei 15.156/2025, applied only on a recorded decision. */
  readonly zikaExtensionDays: number;
  /** ADI 6.327: hospitalisation longer than this moves the start of the count to the discharge (not verified in the ruling). */
  readonly hospitalisationThresholdDays: number;
};

export type PaternityDurations = {
  readonly days: number;
  /** The days depend on a condition the pack cannot check (the 2029 fiscal target). */
  readonly conditional: boolean;
  /** Empresa Cidadã. */
  readonly extensionDays: number;
  /** Lei 15.156/2025, applied only on a recorded decision. */
  readonly zikaDays: number;
  readonly source: string;
};

export type ParentalDurationsContent = {
  readonly maternity: MaternityDurations;
  readonly paternity: PaternityDurations;
  /** Where each value comes from: the field's path to its legal source. */
  readonly citations: Readonly<Record<string, string>>;
};

export type JustifiedAbsenceRow = {
  readonly typeCode: string;
  readonly days: number | null;
  readonly consecutive: boolean;
  readonly cap: { readonly quantity: number; readonly unit: 'days' | 'occurrences'; readonly window: 'rolling_12_months' | 'calendar_year' | 'per_event' | 'per_pregnancy'; readonly parameter: string | null } | null;
  readonly parameter: string | null;
  readonly legalSource: string;
};

export type LeaveRulesContent = {
  readonly employerPaidDays: number;
  readonly aggregationWindowDays: number;
  readonly returnExamThresholdDays: number;
  readonly returnExamCategories: readonly string[];
  readonly accidentProtectionMonths: number;
  readonly pregnancyProtectionMonthsAfterBirth: number;
  readonly paternityProtectionMonthsAfterEnd: number;
  readonly paternityProtectionFrom: string;
  readonly disciplinarySuspensionMaxDays: number;
  readonly justifiedAbsences: readonly JustifiedAbsenceRow[];
};

export type MotiveRow = {
  readonly code: string;
  readonly description: string;
  /** The stretch kinds reported under this motive. */
  readonly stretchKinds: readonly string[];
  /**
   * The stretch is the leave itself under another motive than its type's (an adoption recorded
   * under the maternity type), rather than a later occurrence inside it (an extension).
   */
  readonly replacesType: boolean;
};

export type LeaveMotivesContent = {
  readonly table: string;
  readonly rows: readonly MotiveRow[];
};

const CLT = { title: 'Decreto-Lei 5.452/1943 (CLT), arts. 392, 395, 473', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' };
const ADCT = { title: 'Constituição Federal, ADCT art. 10, § 1º', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' };
const EMPRESA_CIDADA = { title: 'Lei 11.770/2008 (Empresa Cidadã)', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11770.htm' };
const ZIKA = { title: 'Lei 15.156/2025', url: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15156.htm' };
const PATERNITY_2026 = { title: 'Lei 15.371/2026, arts. 10 e 11 (vigência em 2027-01-01)', url: 'https://www2.camara.leg.br/legin/fed/lei/2026/lei-15371-31-marco-2026-798908-publicacaooriginal-178711-pl.html' };
const BENEFITS = { title: 'Lei 8.213/1991, arts. 59 a 63, 71 e 118', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8213cons.htm' };
const NR7 = { title: 'NR-7, itens 7.5.8 a 7.5.11 (exame de retorno)', url: 'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/participacao-social/conselhos-e-orgaos-colegiados/comissao-tripartite-partitaria-permanente/normas-regulamentadora/normas-regulamentadoras-vigentes/nr-07-atualizada-2022.pdf' };
const ESOCIAL_TABLE = { title: 'eSocial, leiautes S-1.3 (cons. até NT 07/2026 rev. 24/09/2026), Anexo I, Tabela 18, conferida em 2026-11-15' };
const ESOCIAL_FAQ = { title: 'eSocial, Perguntas frequentes (FAQ 6.3, 10.31, 10.45) e Tabela 18; consultado em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/empresas/perguntas-frequentes/perguntas-frequentes-producao-empresas-e-ambiente-de-testes/' };

/** The citations shared by every parental version; the paternity days cite their own line. */
const citations = (paternityDays: string): Readonly<Record<string, string>> => ({
  'maternity.birthDays': 'CLT, art. 392 (120 dias)',
  'maternity.startWindowBeforeBirthDays': 'CLT, art. 392 (início entre 28 dias antes do parto e a data deste)',
  'maternity.miscarriageDays': 'CLT, art. 395 (aborto não criminoso: duas semanas)',
  'maternity.stillbirthDays': 'CLT, art. 392 (120 dias; o dispositivo específico do natimorto não foi identificado)',
  'maternity.adoptionDays': 'CLT, art. 392-A (adoção ou guarda para adoção: 120 dias)',
  'maternity.extensionDays': 'Lei 11.770/2008 (Empresa Cidadã: 60 dias)',
  'maternity.zikaExtensionDays': 'Lei 15.156/2025 (60 dias)',
  'maternity.hospitalisationThresholdDays': 'ADI 6.327 (internação por mais de duas semanas; não verificado no acórdão)',
  'paternity.days': paternityDays,
  'paternity.extensionDays': 'Lei 11.770/2008 (Empresa Cidadã: 15 dias)',
  'paternity.zikaDays': 'Lei 15.156/2025 (20 dias)',
});

const PARENTAL_2026_1: ParentalDurationsContent = {
  maternity: {
    birthDays: 120,
    startWindowBeforeBirthDays: 28,
    miscarriageDays: 14,
    stillbirthDays: 120,
    adoptionDays: 120,
    extensionDays: 60,
    zikaExtensionDays: 60,
    hospitalisationThresholdDays: 14,
  },
  paternity: { days: 5, conditional: false, extensionDays: 15, zikaDays: 20, source: 'ADCT art. 10, § 1º' },
  citations: citations('5 dias até 2026-12-31, ADCT art. 10, § 1º'),
};

const PARENTAL_2027_1: ParentalDurationsContent = {
  maternity: {
    birthDays: 120,
    startWindowBeforeBirthDays: 28,
    miscarriageDays: 14,
    stillbirthDays: 120,
    adoptionDays: 120,
    extensionDays: 60,
    zikaExtensionDays: 60,
    hospitalisationThresholdDays: 14,
  },
  paternity: { days: 10, conditional: false, extensionDays: 15, zikaDays: 20, source: 'Lei 15.371/2026, art. 11' },
  citations: citations('10 dias em 2027, Lei 15.371/2026 art. 11'),
};

const PARENTAL_2028_1: ParentalDurationsContent = {
  maternity: {
    birthDays: 120,
    startWindowBeforeBirthDays: 28,
    miscarriageDays: 14,
    stillbirthDays: 120,
    adoptionDays: 120,
    extensionDays: 60,
    zikaExtensionDays: 60,
    hospitalisationThresholdDays: 14,
  },
  paternity: { days: 15, conditional: false, extensionDays: 15, zikaDays: 20, source: 'Lei 15.371/2026, art. 11' },
  citations: citations('15 dias em 2028, Lei 15.371/2026 art. 11'),
};

const PARENTAL_2029_1: ParentalDurationsContent = {
  maternity: {
    birthDays: 120,
    startWindowBeforeBirthDays: 28,
    miscarriageDays: 14,
    stillbirthDays: 120,
    adoptionDays: 120,
    extensionDays: 60,
    zikaExtensionDays: 60,
    hospitalisationThresholdDays: 14,
  },
  paternity: { days: 20, conditional: true, extensionDays: 15, zikaDays: 20, source: 'Lei 15.371/2026, art. 11' },
  citations: citations('20 dias a partir de 2029, condicionados à meta fiscal, Lei 15.371/2026 art. 11'),
};

const LEAVE_RULES: LeaveRulesContent = {
  employerPaidDays: 15,
  aggregationWindowDays: 60,
  returnExamThresholdDays: 30,
  returnExamCategories: ['sickness', 'work_accident', 'parental'],
  accidentProtectionMonths: 12,
  pregnancyProtectionMonthsAfterBirth: 5,
  paternityProtectionMonthsAfterEnd: 1,
  paternityProtectionFrom: '2027-01-01',
  disciplinarySuspensionMaxDays: 30,
  justifiedAbsences: [
    { typeCode: 'br.bereavement', days: 2, consecutive: true, cap: null, parameter: 'time-off.bereavement_days', legalSource: 'CLT art. 473, I' },
    { typeCode: 'br.marriage', days: 3, consecutive: true, cap: null, parameter: 'time-off.marriage_days', legalSource: 'CLT art. 473, II' },
    {
      typeCode: 'br.blood_donation',
      days: 1,
      consecutive: true,
      cap: { quantity: 1, unit: 'occurrences', window: 'rolling_12_months', parameter: 'time-off.blood_donation_quantity' },
      parameter: 'time-off.blood_donation_quantity',
      legalSource: 'CLT art. 473, IV',
    },
    {
      typeCode: 'br.electoral_registration',
      days: 2,
      consecutive: false,
      cap: { quantity: 2, unit: 'days', window: 'per_event', parameter: null },
      parameter: null,
      legalSource: 'CLT art. 473, V',
    },
    { typeCode: 'br.military_service', days: null, consecutive: true, cap: null, parameter: null, legalSource: 'CLT art. 473, VI' },
    { typeCode: 'br.jury_service', days: null, consecutive: true, cap: null, parameter: null, legalSource: 'CLT art. 473, VII' },
    { typeCode: 'br.university_entrance_exam', days: null, consecutive: false, cap: null, parameter: null, legalSource: 'CLT art. 473, VIII' },
    {
      typeCode: 'br.prenatal_appointment',
      days: null,
      consecutive: false,
      cap: { quantity: 6, unit: 'occurrences', window: 'per_pregnancy', parameter: 'time-off.prenatal_appointments' },
      parameter: 'time-off.prenatal_appointments',
      legalSource: 'CLT art. 473, IX',
    },
    {
      typeCode: 'br.child_medical_followup',
      days: 1,
      consecutive: true,
      cap: { quantity: 1, unit: 'days', window: 'calendar_year', parameter: 'time-off.child_medical_days' },
      parameter: 'time-off.child_medical_days',
      legalSource: 'CLT art. 473, X',
    },
    {
      typeCode: 'br.partner_prenatal',
      days: null,
      consecutive: false,
      cap: { quantity: 6, unit: 'occurrences', window: 'per_pregnancy', parameter: 'time-off.partner_prenatal_appointments' },
      parameter: 'time-off.partner_prenatal_appointments',
      legalSource: 'CLT art. 473, XI',
    },
    {
      typeCode: 'br.cancer_screening',
      days: 1,
      consecutive: false,
      cap: { quantity: 3, unit: 'days', window: 'rolling_12_months', parameter: 'time-off.cancer_screening_days' },
      parameter: 'time-off.cancer_screening_days',
      legalSource: 'CLT art. 473, XII',
    },
  ],
};

const LEAVE_MOTIVES: LeaveMotivesContent = {
  table: '18',
  rows: [
    { code: '18', description: 'Prorrogação da licença-maternidade (Empresa Cidadã, Lei 11.770/2008)', stretchKinds: ['maternity_extension'], replacesType: false },
    { code: '19', description: 'Aborto não criminoso', stretchKinds: ['miscarriage_rest'], replacesType: true },
    { code: '20', description: 'Licença-maternidade de adoção ou guarda judicial para fins de adoção', stretchKinds: ['adoption'], replacesType: true },
    { code: '35', description: 'Prorrogação da licença-maternidade por atestado médico (antes e depois do parto)', stretchKinds: ['maternity_medical_extension'], replacesType: false },
    { code: '43', description: 'Prorrogação da licença-maternidade por síndrome congênita associada ao vírus Zika (Lei 15.156/2025)', stretchKinds: ['zika_extension'], replacesType: false },
  ],
};

export const brParentalDurations = defineStatutoryDataset<ParentalDurationsContent>(br, {
  key: 'time-off.parental-durations',
  labelKey: 'huvela.pack.br.time_off.leaves.datasets.parental_durations',
  versions: [
    {
      version: '2026.1',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      publishedAt: '2026-11-14',
      coverageUntil: '2029-12-31',
      sources: [CLT, ADCT, EMPRESA_CIDADA, ZIKA],
      incomplete: 'huvela.pack.br.time_off.leaves.datasets.parental_durations_incomplete',
      hash: 'sha256:a54e34c771bdfbf846149d92d2aa5191899ce6d4e8269cfec97a16ace4c3a355',
      content: PARENTAL_2026_1,
    },
    {
      version: '2027.1',
      validFrom: '2027-01-01',
      validTo: '2027-12-31',
      publishedAt: '2026-11-14',
      coverageUntil: '2029-12-31',
      sources: [CLT, PATERNITY_2026, EMPRESA_CIDADA, ZIKA],
      incomplete: 'huvela.pack.br.time_off.leaves.datasets.parental_durations_incomplete',
      hash: 'sha256:7208f11fe14e42ae66b3ca2d6e3fd167aa023abbb8a963d3c8e57159b1518a3e',
      content: PARENTAL_2027_1,
    },
    {
      version: '2028.1',
      validFrom: '2028-01-01',
      validTo: '2028-12-31',
      publishedAt: '2026-11-14',
      coverageUntil: '2029-12-31',
      sources: [CLT, PATERNITY_2026, EMPRESA_CIDADA, ZIKA],
      incomplete: 'huvela.pack.br.time_off.leaves.datasets.parental_durations_incomplete',
      hash: 'sha256:1abae766ed1b98289620a02c92ebf992a7dec1f4cfd06d8da37647bf46d3093e',
      content: PARENTAL_2028_1,
    },
    {
      version: '2029.1',
      validFrom: '2029-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2029-12-31',
      sources: [CLT, PATERNITY_2026, EMPRESA_CIDADA, ZIKA],
      incomplete: 'huvela.pack.br.time_off.leaves.datasets.parental_durations_incomplete',
      hash: 'sha256:6e129b0b8ef8ad3f47121adef17efaaaf3691d5ab3d2739ab9595a50ae21346e',
      content: PARENTAL_2029_1,
    },
  ],
});

export const brLeaveRules = defineStatutoryDataset<LeaveRulesContent>(br, {
  key: 'time-off.leave-rules',
  labelKey: 'huvela.pack.br.time_off.leaves.datasets.leave_rules',
  versions: [
    {
      version: '2026.1',
      validFrom: '2026-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2029-12-31',
      sources: [CLT, BENEFITS, NR7, PATERNITY_2026],
      hash: 'sha256:6639256aa16d5c995e0f1743446becf82deff99708acf36bc42898bf719b3578',
      content: LEAVE_RULES,
    },
  ],
});

export const brLeaveMotives = defineStatutoryDataset<LeaveMotivesContent>(br, {
  key: 'time-off.leave-motives',
  labelKey: 'huvela.pack.br.time_off.leaves.datasets.leave_motives',
  versions: [
    {
      version: 'S-1.3-2026-11-14',
      validFrom: '2026-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [ESOCIAL_TABLE, ESOCIAL_FAQ],
      incomplete: 'huvela.pack.br.time_off.leaves.datasets.leave_motives_incomplete',
      hash: 'sha256:efc401057fe940a2c6f3a1b5335c004daa02ff1e9239303799c5d09183fedb26',
      content: LEAVE_MOTIVES,
    },
  ],
});

/** The leave datasets, registered with the leaves port. */
export const brLeaveDatasets = [brParentalDurations, brLeaveRules, brLeaveMotives];
