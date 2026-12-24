import { columnMergeRepoint, registerMergeRepoint } from '../../kernel/people-port';
import { issuanceSitting } from './schema';

const mergeRepoint = columnMergeRepoint({
  module: 'issuance',
  // The sitting is the recipient's operational record; owner evidence and Acceptances stay intact.
  moves: [issuanceSitting.personId],
});

export function registerIssuanceMerge(): void {
  registerMergeRepoint(mergeRepoint);
}
