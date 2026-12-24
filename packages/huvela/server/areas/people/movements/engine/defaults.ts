/**
 * Reference defaults of operation group `movements/engine` of the `people` area: the shipped
 * optional Approval Route variants, published once per
 * Organization as retired variants (the default route in code keeps deciding until an
 * administrator publishes a live version of one): for a job change and a reporting change, the
 * line manager at level 2, then HR; for a transfer, the level-2 manager and the Unit Head together,
 * then HR. Keys start with the group's name.
 */
import { publishRouteVariant } from '../../../../kernel/approvals';
import { defineDefaults } from '../../../../kernel/seeding';
import { SHIPPED_VARIANTS } from './request-types';

export const defaults = defineDefaults(SHIPPED_VARIANTS.map(variant => ({
  key: `movements-engine.route.${variant.requestType}.${variant.key}`,
  version: 1,
  async insert(ctx) {
    await publishRouteVariant(ctx, {
      requestType: variant.requestType,
      key: variant.key,
      name: variant.nameKey === 'manager_then_hr' ? 'Gestor de nível 2, depois RH' : 'Gestor de nível 2 e chefe da unidade, depois RH',
      definition: variant.definition,
      retired: true,
      note: 'Variante opcional fornecida com o Huvela',
    }, { expectedVersion: 0 });
  },
})));
