/**
 * The `br` Country Pack's Statutory Dataset `time-off.absence-types`: the statutory Absence Types
 * of a CLT relationship, each with its category, unit, how it is asked for, the evidence it needs,
 * its manager visibility, its legal source and the motive code of eSocial Tabela 18 it is reported
 * under. Not legal advice.
 *
 * Versions (append-only; a published version is never edited):
 *
 * - `2026-11-14` (from 1988-10-05): the first version, which filled only vacation (15) and paid
 *   leave (16) of Tabela 18. It
 *   answers only dates before eSocial's Tabela 18 existed (2014-01-01).
 * - `2026-11-15.2014`, `2026-11-15.2021` and `2026-11-15.2027`: every type checked line by line
 *   against Tabela 18 of the eSocial layout S-1.3 (cons. até NT 07/2026 rev. 24/09/2026, read on
 *   2026-11-15) and the MOS S-1.3 (cons. até a NO S-1.3 12.2026), S-2230 "Informações adicionais"
 *   items 2.1, 2.2 and 14.1. They differ only where the table changed: code 30 (disciplinary
 *   suspension) ended on 2021-07-18, and code 46 (paternity leave) starts on 2027-01-01. They add
 *   `br.intern_recess`, the intern's recess of Lei 11.788/2008 (code 15, mandatory for interns per
 *   MOS item 14.1).
 *
 * Where a type has no code, Tabela 18 lists no motive for it and MOS item 2.2 says such a leave is
 * not reported (an employer may still choose 16 or 21): the short absences of CLT art. 473, an
 * unjustified absence, paternity leave before 2027 and a disciplinary suspension after 2021-07-18.
 * One type stays empty because the official documents do not say how it is reported: the suspension
 * of an employee elected director (needs-validation: br.time-off.officer-suspension-motive). Unpaid
 * leave takes 21 by the employer's option of MOS item 2.2
 * (needs-validation: br.time-off.unpaid-leave-motive). The versions stay marked incomplete: Tabela 18 motives that
 * have no type of their own here (adoption 20, non-criminal abortion 19, the maternity extensions
 * 18, 35 and 43, the paternity variants 47 to 52, and the rest) are not provided.
 * Durations of parental leaves are a separate dataset.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import type { PackAbsenceTypeEntry, PackAbsenceTypesContent } from '../../../../areas/time-off/ports';
import { br } from '../../pack';

/** The content of the first version, as published on 2026-11-14 (its hash covers every value). */
const FIRST: PackAbsenceTypesContent = {
  types: [
    {
      code: 'br.vacation',
      labelKey: 'huvela.pack.br.time_off.types.vacation',
      category: 'vacation',
      unit: 'calendar_days',
      requestMode: 'approval',
      evidence: 'none',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'category',
      protected: false,
      legalSource: 'CLT, arts. 129 a 145',
      officialCode: '15',
      effects: null,
    },
    {
      code: 'br.sickness',
      labelKey: 'huvela.pack.br.time_off.types.sickness',
      category: 'sickness',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 476; Lei 8.213/1991, arts. 59 e 60',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.work_accident',
      labelKey: 'huvela.pack.br.time_off.types.work_accident',
      category: 'work_accident',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'required',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'Lei 8.213/1991, arts. 19, 60 e 118',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.maternity',
      labelKey: 'huvela.pack.br.time_off.types.maternity',
      category: 'parental',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, arts. 392 e 392-A',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.paternity',
      labelKey: 'huvela.pack.br.time_off.types.paternity',
      category: 'parental',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, III; ADCT, art. 10, § 1º',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.bereavement',
      labelKey: 'huvela.pack.br.time_off.types.bereavement',
      category: 'bereavement',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, I',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.marriage',
      labelKey: 'huvela.pack.br.time_off.types.marriage',
      category: 'other',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'category',
      protected: true,
      legalSource: 'CLT, art. 473, II',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.blood_donation',
      labelKey: 'huvela.pack.br.time_off.types.blood_donation',
      category: 'other',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'category',
      protected: true,
      legalSource: 'CLT, art. 473, IV',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.electoral_registration',
      labelKey: 'huvela.pack.br.time_off.types.electoral_registration',
      category: 'civic_duty',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'category',
      protected: true,
      legalSource: 'CLT, art. 473, V',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.military_service',
      labelKey: 'huvela.pack.br.time_off.types.military_service',
      category: 'civic_duty',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'required',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'category',
      protected: true,
      legalSource: 'CLT, arts. 472 e 473, VI',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.prenatal_appointment',
      labelKey: 'huvela.pack.br.time_off.types.prenatal_appointment',
      category: 'parental',
      unit: 'hours',
      requestMode: 'notification',
      evidence: 'optional',
      partialDays: true,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, IX',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.child_medical_followup',
      labelKey: 'huvela.pack.br.time_off.types.child_medical_followup',
      category: 'family_care',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: true,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, X',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.partner_prenatal',
      labelKey: 'huvela.pack.br.time_off.types.partner_prenatal',
      category: 'family_care',
      unit: 'hours',
      requestMode: 'notification',
      evidence: 'optional',
      partialDays: true,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, XI',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.cancer_screening',
      labelKey: 'huvela.pack.br.time_off.types.cancer_screening',
      category: 'other',
      unit: 'calendar_days',
      requestMode: 'notification',
      evidence: 'required',
      partialDays: true,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: true,
      legalSource: 'CLT, art. 473, XII',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.paid_leave',
      labelKey: 'huvela.pack.br.time_off.types.paid_leave',
      category: 'other',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'none',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'category',
      protected: false,
      legalSource: 'CLT, art. 133, II',
      officialCode: '16',
      effects: null,
    },
    {
      code: 'br.unpaid_leave',
      labelKey: 'huvela.pack.br.time_off.types.unpaid_leave',
      category: 'unpaid',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'optional',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'category',
      protected: false,
      legalSource: null,
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.unjustified',
      labelKey: 'huvela.pack.br.time_off.types.unjustified',
      category: 'unjustified',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'none',
      partialDays: true,
      openEnd: false,
      managerVisibility: 'category',
      protected: false,
      legalSource: 'Lei 605/1949, art. 6º; CLT, art. 130',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.disciplinary_suspension',
      labelKey: 'huvela.pack.br.time_off.types.disciplinary_suspension',
      category: 'disciplinary_suspension',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'required',
      partialDays: false,
      openEnd: false,
      managerVisibility: 'dates_only',
      protected: false,
      legalSource: 'CLT, art. 474',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.officer_suspension',
      labelKey: 'huvela.pack.br.time_off.types.officer_suspension',
      category: 'contract_suspension',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'optional',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'category',
      protected: false,
      legalSource: 'TST, Súmula 269',
      officialCode: null,
      effects: null,
    },
    {
      code: 'br.union_mandate',
      labelKey: 'huvela.pack.br.time_off.types.union_mandate',
      category: 'contract_suspension',
      unit: 'calendar_days',
      requestMode: 'hr_only',
      evidence: 'optional',
      partialDays: false,
      openEnd: true,
      managerVisibility: 'category',
      protected: false,
      legalSource: 'CLT, art. 543, § 2º',
      officialCode: null,
      effects: null,
    },
  ],
};

/** The intern's recess (Lei 11.788/2008, art. 13), which the vacation regime `br.intern_recess` uses. */
const INTERN_RECESS: PackAbsenceTypeEntry = {
  code: 'br.intern_recess',
  labelKey: 'huvela.pack.br.time_off.types.intern_recess',
  category: 'vacation',
  unit: 'calendar_days',
  requestMode: 'approval',
  evidence: 'none',
  partialDays: false,
  openEnd: false,
  managerVisibility: 'category',
  protected: false,
  legalSource: 'Lei 11.788/2008, art. 13',
  officialCode: null,
  effects: null,
};

/**
 * Tabela 18 (S-1.3, cons. até NT 07/2026) motive of each type that has one, in force from
 * 2014-01-01: 01 Acidente/doença do trabalho; 03 Acidente/doença não relacionada ao trabalho; 15
 * Gozo de férias ou recesso; 16 Licença remunerada; 17 Licença-maternidade; 21 Licença não
 * remunerada; 24 Mandato sindical; 29 Serviço militar; 30 Suspensão disciplinar (until 2021-07-18).
 */
const MOTIVES_FROM_2014: Readonly<Record<string, string>> = {
  'br.vacation': '15',
  'br.intern_recess': '15',
  'br.sickness': '03',
  'br.work_accident': '01',
  'br.maternity': '17',
  'br.military_service': '29',
  'br.paid_leave': '16',
  'br.unpaid_leave': '21',
  'br.disciplinary_suspension': '30',
  'br.union_mandate': '24',
};

/** Code 30 (Suspensão disciplinar - Art. 474 da CLT) ends on 2021-07-18; no other motive replaces it. */
const MOTIVES_FROM_2021: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(MOTIVES_FROM_2014).filter(([code]) => code !== 'br.disciplinary_suspension'),
);

/** Code 46 (Licença-paternidade) starts on 2027-01-01, with Lei 15.371/2026. */
const MOTIVES_FROM_2027: Readonly<Record<string, string>> = { ...MOTIVES_FROM_2021, 'br.paternity': '46' };

/** The types of the first version and the intern's recess, each with its motive. */
function withMotives(motives: Readonly<Record<string, string>>): PackAbsenceTypesContent {
  const types = FIRST.types.flatMap(type => (type.code === 'br.vacation' ? [type, INTERN_RECESS] : [type]));
  return { types: types.map(type => ({ ...type, officialCode: motives[type.code] ?? null })) };
}

const TABELA_18 = {
  title: 'eSocial, leiautes S-1.3 (cons. até NT 07/2026 rev. 24/09/2026), Anexo I, Tabela 18 - Motivos de Afastamento, lida em 2026-11-15',
  url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-v-s-1-3-nt-07-2026-rev-24-09-2026/tabelas.html',
};
const MOS = {
  title: 'Manual de Orientação do eSocial S-1.3 (cons. até a NO S-1.3 12.2026), S-2230, itens 2.1, 2.2 e 14.1',
  url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais/mos-s-1-3-consolidada-ate-a-no-s-1-3-12-2026.pdf',
};
const LAWS = [
  { title: 'Consolidação das Leis do Trabalho (Decreto-Lei nº 5.452/1943), arts. 129 a 145, 392, 472 a 476 e 543', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm' },
  { title: 'Lei nº 8.213/1991, arts. 19, 59, 60 e 118', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8213cons.htm' },
  { title: 'Lei nº 11.788/2008, art. 13 (recesso do estagiário)', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11788.htm' },
];

export const brAbsenceTypesDataset = defineStatutoryDataset<PackAbsenceTypesContent>(br, {
  key: 'time-off.absence-types',
  labelKey: 'huvela.pack.br.time_off.datasets.absence_types',
  versions: [
    {
      version: '2026-11-14',
      validFrom: '1988-10-05',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Consolidação das Leis do Trabalho (Decreto-Lei nº 5.452/1943), arts. 129 a 145, 392, 472 a 476 e 543', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm' },
        { title: 'Lei nº 8.213/1991, arts. 19, 59, 60 e 118', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8213cons.htm' },
        { title: 'eSocial, Tabela 18 (motivos de afastamento), leiaute S-1.2, códigos 15 e 16', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica' },
      ],
      incomplete: 'huvela.pack.br.time_off.datasets.absence_types_incomplete',
      hash: 'sha256:d12595685cf1213904bcb186a8fdf200d7fbafddbbe4e6a244cd5adadde8383e',
      content: FIRST,
    },
    {
      version: '2026-11-15.2014',
      validFrom: '2014-01-01',
      validTo: '2021-07-18',
      publishedAt: '2026-11-15',
      coverageUntil: '2027-12-31',
      sources: [...LAWS, TABELA_18, MOS],
      incomplete: 'huvela.pack.br.time_off.datasets.absence_types_checked',
      hash: 'sha256:264e618630c122f5edeb0692508a813eaa2293f4cac7467af44f355955e08b87',
      content: withMotives(MOTIVES_FROM_2014),
    },
    {
      version: '2026-11-15.2021',
      validFrom: '2021-07-19',
      validTo: '2026-12-31',
      publishedAt: '2026-11-15',
      coverageUntil: '2027-12-31',
      sources: [...LAWS, TABELA_18, MOS],
      incomplete: 'huvela.pack.br.time_off.datasets.absence_types_checked',
      hash: 'sha256:87f75a639b34cb45e82f3ef9de5dda16360380a15f8691617a864817f6de27ab',
      content: withMotives(MOTIVES_FROM_2021),
    },
    {
      version: '2026-11-15.2027',
      validFrom: '2027-01-01',
      validTo: null,
      publishedAt: '2026-11-15',
      coverageUntil: '2027-12-31',
      sources: [...LAWS, TABELA_18, MOS, { title: 'Lei nº 15.371/2026 (licença-paternidade, vigência em 2027-01-01)', url: 'https://www2.camara.leg.br/legin/fed/lei/2026/lei-15371-31-marco-2026-798908-publicacaooriginal-178711-pl.html' }],
      incomplete: 'huvela.pack.br.time_off.datasets.absence_types_checked',
      hash: 'sha256:5e88b643cd80e815ed70d92ab2cfc8961398acbc7ba892c61b2f2b0e3aaee3b7',
      content: withMotives(MOTIVES_FROM_2027),
    },
  ],
});
