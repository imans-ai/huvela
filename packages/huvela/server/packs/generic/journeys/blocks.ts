/**
 * The `generic` Country Pack's implementation of the `journeys.blocks` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { journeyBlocksPort } from '../../../areas/journeys/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericJourneyBlocks = implementPort(generic, journeyBlocksPort, {
  blockFor: () => ({ phases: [], items: [] }),
});
