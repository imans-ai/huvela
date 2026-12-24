/**
 * Ports declared by operation group `requests` of the `services` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

export interface EthicsProvider {
  readonly channel?: (ctx: OperationContext, input: { legalEntityId: Id }) => Promise<{ receiving: boolean; address: string | null }>;
  readonly intake?: (ctx: CommandContext, input: { source: { area: 'services'; ref: { kind: string; id: Id } }; shareReporter: true; reporterPersonId: Id }) => Promise<{ referralId: Id }>;
}

let provider: EthicsProvider = {};

export function registerServiceEthics(providerForServices: EthicsProvider): () => void {
  const previous = provider;
  provider = providerForServices;
  return () => {
    if (provider === providerForServices) provider = previous;
  };
}

export const ethicsProvider = (): EthicsProvider => provider;
