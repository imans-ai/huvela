import { index, jsonb } from 'drizzle-orm/pg-core';
import { idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';

/** No protocol, request id, person, agent, free text or original evidence. */
export interface ReportFacts {
  readonly firstAnswer: number | null;
  readonly timeToResolve: number | null;
  readonly firstAnswerOnTime: boolean | null;
  readonly resolutionOnTime: boolean | null;
  readonly resolved: boolean;
  readonly reopened: boolean;
  readonly rating: boolean | null;
  readonly code: string | null;
  readonly origin: string;
}

export const servicesReportHistory = tenantTable('services_report_history', {
  serviceId: idColumn('service_id').notNull(),
  deskId: idColumn('desk_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  submittedAt: instantColumn('submitted_at').notNull(),
  facts: jsonb('facts').$type<ReportFacts>().notNull(),
}, table => [index('services_report_history_period_idx').on(table.organizationId, table.submittedAt)]);
