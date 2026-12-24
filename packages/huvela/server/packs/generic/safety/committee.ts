/**
 * The `generic` Country Pack's implementation of the `safety.committee` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { committeePack } from '../../../areas/safety/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericSafetyCommittee = implementPort(generic, committeePack, {});
