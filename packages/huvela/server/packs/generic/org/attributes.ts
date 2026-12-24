/**
 * The `generic` Country Pack's implementation of the `org.attributes` port: without a pack, a Job
 * and a Position carry no attributes, so only an empty part is accepted, and a Job is its own
 * occupation group. Registered from the `org` area's `structure` composition part.
 */
import { implementPort } from '../../../kernel/country/ports';
import { NO_ATTRIBUTES, type OrgAttributesPort, orgAttributesPort } from '../../../areas/org/ports';
import { generic } from '../pack';

const attributes: OrgAttributesPort = {
  jobSchema: () => NO_ATTRIBUTES,
  positionSchema: () => NO_ATTRIBUTES,
  validateJob(job) {
    const keys = Object.keys(job.attributes);
    if (keys.length === 0) return { valid: true, value: {}, schemaVersion: NO_ATTRIBUTES.version };
    return { valid: false, issues: keys.map(key => ({ path: [key], i18nKey: 'huvela.org.structure.errors.attribute_unknown' })) };
  },
  occupationGroup: () => null,
};

/** No Job or Position attributes. */
export const genericOrgAttributes = implementPort(generic, orgAttributesPort, attributes);
