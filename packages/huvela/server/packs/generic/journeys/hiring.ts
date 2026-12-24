/**
 * The `generic` Country Pack's implementation of the `journeys.hiring` port. The `generic` pack
 * answers what the log's "International core" says, and `unsupported` where the port is statutory.
 */
import { type HiringPort, hiringPort } from '../../../areas/journeys/ports';
import { implementPort } from '../../../kernel/country/ports';
import { generic } from '../pack';

export const genericHiring = implementPort<HiringPort>(generic, hiringPort, {
  kitFor: ({ kind }) => kind === 'contractor'
    ? [{ key: 'journeys.service_contract', owner: 'journeys', labelKey: 'huvela.pack.generic.journeys.service_contract', journeyKind: 'onboarding', documentType: 'service_contract' }]
    : [],
});
