/**
 * The Catalog of attention point topics: what a point raised at a Check-in is about. The
 * Organization edits the list; starter items come from this group's defaults. No topic is about
 * health: the screen says not to record health information.
 */
import { defineCatalogKind } from '../../../kernel/catalog';

export const attentionTopic = defineCatalogKind({ key: 'journeys.attention_topic', labelKey: 'huvela.journeys.onboarding.catalogs.attention_topic' });

/** The starter topics, each with a copy key. */
export const ATTENTION_TOPIC_STARTERS = ['tools_and_access', 'workload', 'team_integration', 'role_clarity', 'training', 'schedule'] as const;
