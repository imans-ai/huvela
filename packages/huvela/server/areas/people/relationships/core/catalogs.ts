/**
 * The Catalog Kind of the group (ADR 0015 item 2): the reasons of a Movement. The starter items are
 * named after the reason classes (promotion, lateral move, demotion, reorganization, merit,
 * adjustment, extension, conversion); the Organization adds its own and the pack may map them to
 * official codes. A hire needs no reason.
 */
import { defineCatalogKind } from '../../../../kernel/catalog';

export const movementReason = defineCatalogKind({ key: 'people.movement_reason', labelKey: 'huvela.people.relationships_core.catalogs.movement_reason' });
