/**
 * The `br` Country Pack's implementations of the `people` area's pack ports, one file per port,
 * registered from the area's composition parts, with the datasets each reads.
 */
export * from './identity';
export * from './relationship';
export * from './requirements';
export * from './separation';
export { CHAIN_CODES } from './domain/chains';
export type { ChainCodeKind, ChainCodes } from './domain/chains';
export { brMovementRules } from './datasets/movement-rules';
export { filingDeadline, personalDataFiling } from './movement-rules';
export type { MovementRulesContent, TermLimit } from './movement-rules';
