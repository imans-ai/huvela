import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';

export interface ClimateEthics {
  channel(ctx: OperationContext, input: { legalEntityId: Id }): Promise<{ address: string | null; receiving: boolean }>;
  refer?(ctx: CommandContext, input: { source: { area: 'climate' }; text: string; shareReporter: false }): Promise<unknown>;
}

let current: ClimateEthics | undefined;

export function registerClimateEthics(port: ClimateEthics): () => void {
  const previous = current;
  current = port;
  return () => {
    current = previous;
  };
}

export const climateEthics = () => current;
