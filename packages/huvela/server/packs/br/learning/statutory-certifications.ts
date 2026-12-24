import { STATUTORY_CERTIFICATIONS_DATASET, type StatutoryCertifications } from '../../../areas/learning/ports';
import { contentHash, defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

// Candidate coverage of the training the NRs require (NR-1 and each NR named below).
const content: StatutoryCertifications = {
  review: 'incomplete',
  certifications: {
    nr_10_basic: { basis: 'NR-10', minimumMinutes: 2400, validityMonths: 24, deliveryConstraint: null, absenceDays: null, movementTypes: [] },
    nr_10_sep: { basis: 'NR-10', minimumMinutes: 2400, validityMonths: 24, deliveryConstraint: null, absenceDays: null, movementTypes: [] },
    nr_12_operator: { basis: 'NR-12', minimumMinutes: null, validityMonths: null, deliveryConstraint: null, absenceDays: null, movementTypes: [] },
    nr_33_worker: { basis: 'NR-33', minimumMinutes: 960, validityMonths: 12, deliveryConstraint: null, absenceDays: null, movementTypes: [] },
    nr_33_supervisor: { basis: 'NR-33', minimumMinutes: 2400, validityMonths: 12, deliveryConstraint: null, absenceDays: null, movementTypes: [] },
    nr_35_height: { basis: 'NR-35', minimumMinutes: 480, validityMonths: 24, deliveryConstraint: null, absenceDays: 90, movementTypes: [] },
  },
};

export const brStatutoryCertifications = defineStatutoryDataset(br, {
  key: STATUTORY_CERTIFICATIONS_DATASET, labelKey: 'huvela.learning.compliance_view.statutory',
  versions: [{ version: '2026.1', validFrom: '2026-01-01', validTo: null, publishedAt: '2026-11-18', coverageUntil: '2026-12-31',
    sources: [{ title: 'Ministério do Trabalho e Emprego — Normas Regulamentadoras', url: 'https://www.gov.br/trabalho-e-emprego/pt-br/acesso-a-informacao/participacao-social/conselhos-e-orgaos-colegiados/comissao-tripartite-partitaria-permanente/normas-regulamentadora' }],
    incomplete: 'huvela.learning.compliance_view.needs_review', hash: contentHash(content), content,
  }],
});
