/**
 * The `generic` Country Pack's implementation of the `safety.programmes` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { programmesPack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericSafetyProgrammes = implementPort(generic, programmesPack, {
  version: 'records-only',
  metric: { key: 'recorded-lost-time', multiplier: 1000000, consequences: ['lost_time', 'permanent', 'fatal'], commuting: false, thirdParties: false, deaths: true },
});
