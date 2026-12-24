/**
 * Processing Registry declarations of operation group `desk` of the `services` area. Spread into
 * the area's `privacy.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { ProcessingDeclaration } from '../../../kernel/privacy';
import { servicesContactPreference } from './schema';

export const privacy = [{
  activity: 'services.contact_preferences',
  purposeKey: 'huvela.services.team.contact_purpose',
  dataClasses: ['employment'],
  tables: [servicesContactPreference],
  legalBasis: 'legitimate_interest',
  retention: 'labour.records',
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
