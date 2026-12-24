/**
 * The `generic` Country Pack's implementation of the `career.mobilityNotices` port. The `generic`
 * pack answers what the log's "International core" says, and `unsupported` where the port is
 * statutory.
 */
import { mobilityNoticesPort } from '../../../areas/career/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericMobilityNotices = implementPort(generic, mobilityNoticesPort, { notices: () => [] });
