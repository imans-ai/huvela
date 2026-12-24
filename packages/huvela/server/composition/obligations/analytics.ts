import { quotaStatus } from '../../areas/obligations';
import { obligationDefinitionsPort } from '../../areas/obligations/ports';
import { type OfficialFigureRegistration, registerOfficialFigure } from '../../kernel/analytics';
import { capability } from '../../kernel/country';
import { getLegalEntity, listEstablishments } from '../../kernel/structure';

function quota(scopeKind: 'legal_entity' | 'establishment', name: 'disability' | 'apprentice', legalBasis: string): OfficialFigureRegistration {
  return {
    code: `obligations.${name}_quota`, scopeKind, legalBasis,
    capability: 'huvela.obligations.view', classes: ['protected'],
    async applicability(ctx, { legalEntityId }, date) {
      return legalEntityId !== null && capability(await getLegalEntity(ctx, { id: legalEntityId }), obligationDefinitionsPort, date).level !== 'unsupported';
    },
    async read(ctx, { scope, legalEntityId }, date) {
      if (!legalEntityId) return { status: 'unsupported' };
      const quota = await quotaStatus(ctx, { legalEntityId, date });
      if (quota.status === 'unsupported') return quota;
      // Quota bases and rounding still need specialist validation. Do not infer a deficit from the
      // indicative headcount.
      if (quota.status === 'needs_review') {
        if (scope.kind === 'establishment') {
          const row = quota.establishments.find(item => item.establishmentId === scope.id);
          return { status: 'needs_review', facts: { employeeBase: row?.employeeBase ?? 0, apprentices: row?.apprentices ?? 0 } };
        }
        const establishments = await listEstablishments(ctx, { legalEntityId, on: date, includeInactive: true });
        return { status: 'needs_review', facts: { employeeBase: quota.employeeBase, unassigned: quota.unassigned }, breakdown: quota.establishments.map(row => ({
          establishment: establishments.find(item => item.id === row.establishmentId)?.attributes?.name ?? row.establishmentId,
          employeeBase: row.employeeBase, apprentices: row.apprentices,
        })) };
      }
      // The existing computed contract is entity-wide; it does not certify a per-Establishment result.
      if (scope.kind === 'establishment') return { status: 'needs_review' };
      const row = quota.quotas.find(item => item.code === name);
      if (!row) return { status: 'not_applicable' };
      return { status: 'available', facts: { employeeBase: row.base, required: row.required, filled: row.filled, source: row.source },
        ...(row.filled === null ? {} : { deficit: Math.max(0, row.required - row.filled) }) };
    },
    ownerRoute: () => '/huvela/obligations',
  };
}

export function register(): void {
  registerOfficialFigure(quota('legal_entity', 'disability', 'Lei 8.213/1991, art. 93'));
  registerOfficialFigure(quota('establishment', 'apprentice', 'CLT, art. 429'));
}
