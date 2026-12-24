/**
 * Where the LGPD states each legal basis (`privacy.legal-bases`, ADR 0011): art. 7º for personal
 * data, art. 11 for sensitive data. Legitimate interest and credit protection do not allow sensitive
 * data; fraud prevention is a basis for sensitive data only.
 *
 * Source: Lei 13.709/2018 (LGPD), arts. 7º and 11. Not legal advice:
 * every entry awaits validation by a data-protection specialist.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { LEGAL_BASES_DATASET, type LegalBasesContent } from '../../../kernel/privacy/ports';
import { br } from '../pack';

const content: LegalBasesContent = {
  consent: { article: 'LGPD, art. 7º, I', sensitiveArticle: 'LGPD, art. 11, I', awaitingValidation: true },
  legal_obligation: { article: 'LGPD, art. 7º, II', sensitiveArticle: 'LGPD, art. 11, II, a', awaitingValidation: true },
  public_interest: { article: 'LGPD, art. 7º, III', sensitiveArticle: 'LGPD, art. 11, II, b', awaitingValidation: true },
  research: { article: 'LGPD, art. 7º, IV', sensitiveArticle: 'LGPD, art. 11, II, c', awaitingValidation: true },
  contract: { article: 'LGPD, art. 7º, V', sensitiveArticle: 'LGPD, art. 11, II, d', awaitingValidation: true },
  exercise_of_rights: { article: 'LGPD, art. 7º, VI', sensitiveArticle: 'LGPD, art. 11, II, d', awaitingValidation: true },
  vital_interest: { article: 'LGPD, art. 7º, VII', sensitiveArticle: 'LGPD, art. 11, II, e', awaitingValidation: true },
  health_protection: { article: 'LGPD, art. 7º, VIII', sensitiveArticle: 'LGPD, art. 11, II, f', awaitingValidation: true },
  legitimate_interest: { article: 'LGPD, art. 7º, IX', sensitiveArticle: null, awaitingValidation: true },
  credit_protection: { article: 'LGPD, art. 7º, X', sensitiveArticle: null, awaitingValidation: true },
  fraud_prevention: { article: 'LGPD, art. 11, II, g', sensitiveArticle: 'LGPD, art. 11, II, g', awaitingValidation: true },
};

export const brLegalBases = defineStatutoryDataset<LegalBasesContent>(br, {
  key: LEGAL_BASES_DATASET,
  labelKey: 'huvela.pack.br.privacy.datasets.legal_bases',
  versions: [
    {
      version: '2026.1',
      validFrom: '2020-09-18',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'Lei 13.709/2018 (LGPD), arts. 7º and 11', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/L13709.htm' }],
      hash: 'sha256:9cf6e33936a1d4d5a78a5a7103adf85bc6ee25420cbeec7e5c62f358eb1da076',
      content,
    },
  ],
});
