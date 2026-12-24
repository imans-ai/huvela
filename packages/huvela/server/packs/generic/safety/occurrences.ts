/**
 * The `generic` Country Pack's implementation of the `safety.occurrences` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { occurrencePack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericSafetyOccurrences = implementPort(generic, occurrencePack, {
  investigationRequired: ({ injured, kind }) => injured || kind === 'near_miss' || kind === 'work_refusal' ? 'recommended' : 'optional',
});
