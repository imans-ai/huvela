/**
 * Brazil's governance deadlines (`governance.deadlines`).
 *
 * - Data-subject requests: only confirmation and access have a legal deadline, the complete
 *   declaration within 15 days of the request (LGPD, art. 19, II); the deadlines of the other rights
 *   need a specialist's validation and are left out, so those requests show none.
 * - Incidents: the controller communicates the authority (ANPD) and the data subjects within three
 *   business days of learning that personal data was affected, when the incident may cause relevant
 *   risk or damage (Resolução CD/ANPD 15/2024, arts. 6º and 9º).
 *
 * Not legal advice: every entry awaits validation, and its note carries what could not be
 * confirmed.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { DEADLINES_DATASET, type GovernanceDeadlinesContent } from '../../../areas/governance/ports';
import { br } from '../pack';

const ART19 = 'LGPD, art. 19, II';
const NOTE19 = 'The complete declaration is due within 15 days of the request; a simplified confirmation is due at once (de imediato). Whether a deadline falling on a non-business day moves is not verified (não verificado).';
const RES15 = 'Resolução CD/ANPD 15/2024';
const NOTE15 = 'Counted from the day the controller learned that personal data was affected. Which days count as business days for the authority is not verified: national holidays only, no local ones (não verificado). Doubled for an eligible small processing agent (art. 6º, § 8º), not applied here.';

const content: GovernanceDeadlinesContent = {
  requests: {
    confirmation: { rule: { amount: 15, unit: 'calendar_days', dayKind: null, nextBusinessDay: false }, source: ART19, awaitingValidation: true, note: NOTE19 },
    access: { rule: { amount: 15, unit: 'calendar_days', dayKind: null, nextBusinessDay: false }, source: ART19, awaitingValidation: true, note: NOTE19 },
  },
  incidents: {
    authority: { rule: { amount: 3, unit: 'business_days', dayKind: 'banking', nextBusinessDay: false }, source: `${RES15}, art. 6º`, awaitingValidation: true, note: NOTE15 },
    subjects: { rule: { amount: 3, unit: 'business_days', dayKind: 'banking', nextBusinessDay: false }, source: `${RES15}, art. 9º`, awaitingValidation: true, note: NOTE15 },
  },
};

export const brGovernanceDeadlines = defineStatutoryDataset<GovernanceDeadlinesContent>(br, {
  key: DEADLINES_DATASET,
  labelKey: 'huvela.pack.br.governance.datasets.deadlines',
  versions: [
    {
      version: '2026.1',
      validFrom: '2020-09-18',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Lei 13.709/2018 (LGPD), art. 19', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/L13709.htm' },
        { title: 'Resolução CD/ANPD 15/2024, arts. 6º and 9º', url: 'https://bibliotecadigital.mj.gov.br/bitstream/1/12879/2/RES_ANPD_2024_15.html' },
      ],
      hash: 'sha256:fe2aa6b16b795007e2e127a8438584ff5fdb94c39f16782729d6f3e82c28d70d',
      content,
    },
  ],
});
