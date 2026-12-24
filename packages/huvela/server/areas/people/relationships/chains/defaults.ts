/**
 * Reference defaults of operation group `relationships/chains` of the `people` area: the starter
 * items of the `people.movement_reason` Catalog a termination offers, one per termination reason
 * class of the `generic` pack (resignation, dismissal without and for cause, mutual agreement, end
 * of term, retirement, death, transfer within the group), inserted once into every Organization and
 * left alone once it holds the code. A pack maps them to its official motives. Keys start with the
 * group's name. Joined by the area's `defaults.ts`.
 */
import { catalogStarterItems } from '../../../../kernel/catalog';
import { defineDefaults } from '../../../../kernel/seeding';
import { movementReason } from '../core/catalogs';
import { TERMINATION_REASONS } from './domain/chains';

export const defaults = defineDefaults(
  catalogStarterItems(movementReason, TERMINATION_REASONS.map(code => ({ code, labelKey: `huvela.people.relationships_chains.reasons.${code}` })))
    .map(item => ({ ...item, key: `relationships-chains.${item.key}` })),
);
