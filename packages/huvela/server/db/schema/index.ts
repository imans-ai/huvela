/**
 * Huvela's Drizzle schema: every table the app owns, in the Postgres schema
 * `huvela`. The drizzle-kit entry point (`drizzle.config.ts`).
 *
 * Each module that owns tables keeps them in its own `schema.ts`, listed here.
 */
export { huvelaSchema } from './columns';
export * from '../../kernel/numbering/schema';
export * from '../../kernel/http/schema';
export * from '../../kernel/outbox/schema';
export * from '../../kernel/scheduler/schema';
export * from '../../kernel/audit/schema';
export * from '../../kernel/structure/schema';
export * from '../../kernel/rules/schema';
export * from '../../kernel/periods/schema';
export * from '../../kernel/calendar/schema';
export * from '../../kernel/approvals/schema';
export * from '../../kernel/tasks/schema';
export * from '../../kernel/inbox/schema';
export * from '../../kernel/access/schema';
export * from '../../kernel/audience/schema';
export * from '../../kernel/questionnaire/schema';
export * from '../../kernel/devices/schema';
export * from '../../kernel/custom-fields/schema';
export * from '../../kernel/catalog/schema';
export * from '../../kernel/documents/schema';
export * from '../../kernel/notifications/schema';
export * from '../../kernel/privacy/schema';
export * from '../../kernel/import/schema';
export * from '../../kernel/agenda/schema';
export * from '../../kernel/action-plans/schema';
export * from '../../kernel/analytics/schema';
export * from '../../areas/governance/schema';
export * from '../../kernel/seeding/schema';
export * from '../../areas/org/schema';
export * from '../../areas/people/schema';
export * from '../../areas/time-off/schema';
export * from '../../areas/timeclock/schema';
export * from '../../areas/worktime/schema';
export * from '../../areas/pay/schema';
export * from '../../areas/benefits/schema';
export * from '../../areas/payroll/schema';
export * from '../../areas/obligations/schema';
export * from '../../areas/compensation/schema';
export * from '../../areas/competencies/schema';
export * from '../../areas/goals/schema';
export * from '../../areas/performance/schema';
export * from '../../areas/learning/schema';
export * from '../../areas/career/schema';
export * from '../../areas/succession/schema';
export * from '../../areas/recruiting/schema';
export * from '../../areas/journeys/schema';
export * from '../../areas/assets/schema';
export * from '../../areas/safety/schema';
export * from '../../areas/occupational-health/schema';
export * from '../../areas/issuance/schema';
export * from '../../areas/wellbeing/schema';
export * from '../../areas/services/schema';
export * from '../../areas/climate/schema';
export * from '../../areas/recognition/schema';
export * from '../../areas/assessments/schema';
export * from '../../areas/intranet/schema';
export * from '../../areas/insights/schema';
