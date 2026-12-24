/**
 * The `br` Country Pack's privacy datasets (ADR 0011), registered from the privacy module's
 * composition file: the legal minimum retention per retention rule and the LGPD article of each
 * legal basis. Both await specialist validation.
 */
import { brLegalBases } from './legal-bases';
import { brRetentionMinima } from './retention-minima';

export { brLegalBases, brRetentionMinima };

export const brPrivacyDatasets = [brRetentionMinima, brLegalBases];
