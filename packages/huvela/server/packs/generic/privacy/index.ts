/**
 * The generic pack supplies a policy default for the talent pool, not a legal requirement. Rules
 * not listed remain without a default.
 */
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { RETENTION_MINIMA_DATASET, type RetentionMinimaContent } from '../../../kernel/privacy/ports';
import { generic } from '../pack';

const retention: RetentionMinimaContent = {
  'recruiting.pool': {
    months: 0,
    defaultMonths: 1,
    countedFrom: 'the expiry or withdrawal of pool consent',
    source: 'Huvela product policy',
    awaitingValidation: false,
    note: 'No statutory minimum is supplied. The policy period needs Organization confirmation.',
  },
};

export const genericPrivacyDatasets = [defineStatutoryDataset(generic, {
  key: RETENTION_MINIMA_DATASET,
  labelKey: 'huvela.recruiting.talent.periods',
  versions: [{
    version: '2026.1', validFrom: '2000-01-01', validTo: null, publishedAt: '2026-11-18', coverageUntil: '2027-12-31',
    sources: [{ title: 'Huvela recruiting product policy' }],
    hash: 'sha256:9fb73f8e32b6d0743cab7908a9a514565c67687ad30474b84e586ced404e701e',
    content: retention,
  }],
})];
