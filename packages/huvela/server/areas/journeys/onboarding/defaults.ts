/**
 * Reference defaults of operation group `onboarding` of the `journeys` area, joined by the area's
 * `defaults.ts`: the starter topics of attention points (the Catalog `journeys.attention_topic`).
 * The shipped onboarding template (`./template.ts`) is installed with the engine's catch-all
 * templates.
 */
import { catalogStarterItems } from '../../../kernel/catalog';
import { defineDefaults } from '../../../kernel/seeding';
import { ATTENTION_TOPIC_STARTERS, attentionTopic } from './catalogs';

export const defaults = defineDefaults(catalogStarterItems(attentionTopic, ATTENTION_TOPIC_STARTERS.map(code => ({
  code, labelKey: `huvela.journeys.onboarding.attention_topics.${code}`,
}))).map(item => ({ ...item, key: `onboarding.${item.key}` })));
