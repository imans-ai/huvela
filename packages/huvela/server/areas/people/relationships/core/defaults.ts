/**
 * Reference defaults of operation group `relationships/core` of the `people` area: the starter
 * items of the `people.movement_reason` Catalog, one per reason class (promotion, lateral move,
 * demotion, reorganization, merit, adjustment, extension, conversion, collective adjustment,
 * equity, retention), inserted once into
 * every Organization and left alone once it holds the code. Keys start with the group's name.
 * Joined by the area's `defaults.ts`.
 */
import { catalogStarterItems } from '../../../../kernel/catalog';
import { defineDefaults } from '../../../../kernel/seeding';
import { movementReason } from './catalogs';
import { REASON_CLASSES } from './domain/movement-types';

export const defaults = defineDefaults(
  catalogStarterItems(movementReason, REASON_CLASSES.map(code => ({ code, labelKey: `huvela.people.relationships_core.reasons.${code}` })))
    .map(item => ({ ...item, key: `relationships-core.${item.key}` })),
);
