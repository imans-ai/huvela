/** How a governance deadline was found, as stored with the record it applies to. */
import type { DatasetPin } from '../../kernel/country';
import type { LocalDate } from '../../kernel/time';
import type { GovernanceDeadlineRule } from './ports';

export interface StoredDeadline {
  readonly dueOn: LocalDate;
  /** The Legal Entity whose deadline it is (the earliest, when the record spans several). */
  readonly legalEntityId: string;
  readonly rule: GovernanceDeadlineRule;
  readonly source: string;
  readonly awaitingValidation: boolean;
  readonly note: string | null;
  /** The datasets the deadline used: the governance one and the calendar's. */
  readonly versions: readonly DatasetPin[];
  /** The Organization days the deadline passed over. */
  readonly organizationDays: readonly string[];
}
