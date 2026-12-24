/**
 * The `br` Country Pack's implementation of the `org.attributes` port: a Job carries its CBO
 * occupation (a code of the dataset `org.cbo` in force on the fact date), whether it demands
 * professional training and whether its holders form a differentiated category; its occupation
 * group is the CBO family, the first four digits. Positions carry nothing of their own yet.
 * Registered from the `org` area's `structure` composition part.
 *
 * The level is `partial`: the CBO table shipped is a confirmed subset of the official one (see
 * `datasets/cbo.ts`), so a valid code outside it is refused until the table is completed.
 */
import { implementPort, readDataset } from '../../../kernel/country/ports';
import type { LocalDate } from '../../../kernel/time';
import { type AttributeSchema, NO_ATTRIBUTES, type OrgAttributesPort, orgAttributesPort } from '../../../areas/org/ports';
import { br } from '../pack';
import { brCbo } from './datasets/cbo';
import { type CboOnDate, JOB_ATTRIBUTE_SCHEMA_VERSION, cboFamily, checkJobAttributes } from './domain/cbo';

const LABELS = 'huvela.pack.br.org.attributes';
const ERRORS = 'huvela.pack.br.org.errors';

const JOB_SCHEMA: AttributeSchema = Object.freeze({
  version: JOB_ATTRIBUTE_SCHEMA_VERSION,
  fields: Object.freeze([
    { key: 'cbo', labelKey: `${LABELS}.cbo`, type: 'code', dataset: 'org.cbo' },
    { key: 'demandsProfessionalTraining', labelKey: `${LABELS}.demands_professional_training`, type: 'boolean' },
    { key: 'differentiatedCategory', labelKey: `${LABELS}.differentiated_category`, type: 'boolean' },
  ] as const),
});

/** The CBO table on a fact date. */
function cboOn(on: LocalDate): CboOnDate {
  const found = readDataset(brCbo, on);
  if (found.status === 'found') return { status: 'found', content: found.content };
  return found.status === 'stale_dataset' ? { status: 'stale' } : { status: 'not_in_force' };
}

const attributes: OrgAttributesPort = {
  jobSchema: () => JOB_SCHEMA,
  positionSchema: () => NO_ATTRIBUTES,
  validateJob(job, on) {
    const { value, issues } = checkJobAttributes(job.attributes, cboOn(on));
    if (issues.length > 0) return { valid: false, issues: issues.map(issue => ({ path: issue.path, i18nKey: `${ERRORS}.${issue.reason}` })) };
    return { valid: true, value: { ...value }, schemaVersion: JOB_SCHEMA.version };
  },
  occupationGroup: job => cboFamily(job.attributes.cbo),
};

/** CBO, professional training and differentiated category on Jobs. */
export const brOrgAttributes = implementPort(br, orgAttributesPort, attributes, {
  level: 'partial',
  notes: ['huvela.pack.br.org.notes.cbo_subset'],
});

export { brCbo } from './datasets/cbo';
