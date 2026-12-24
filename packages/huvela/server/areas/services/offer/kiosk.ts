import type { OperationContext } from '../../../kernel/http';
import type { EmploymentFacts } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { deskServiceEntries } from './desk-services';
import { kioskAllowed } from './domain/desk-service';

/** The same published audience and stage rules as the portal, narrowed to the kiosk allow-list. */
export async function kioskEntries(ctx: OperationContext, worker: EmploymentFacts, on: LocalDate) {
  const entries = await deskServiceEntries(ctx, { personId: worker.personId, asked: worker.relationshipId, on, stage: 'worker', manages: false });
  return entries.filter(({ version }) => kioskAllowed(version.terms)).sort((a, b) => a.row.key.localeCompare(b.row.key));
}
