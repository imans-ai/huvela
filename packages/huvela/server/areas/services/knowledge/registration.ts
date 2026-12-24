import { defineCatalogKind, registerCatalogKind } from '../../../kernel/catalog';
import { policyPublished } from '../../../kernel/documents';
import { subjectKinds } from '../../../kernel/ids';
import { defineHomeCard, defineSearchSource, registerHomeCard, registerSearchSource } from '../../../kernel/nav';
import { type Subscriber, subscribe } from '../../../kernel/outbox';
import { SERVICES_HANDLE } from '../desk/kinds';
import { KNOWLEDGE_KEY } from './content';
import { onArticlePolicyPublished } from './feedback';
import { reviewItems, searchArticles } from './reads';
import { articleKind } from './store';
import type { z } from 'zod';

const source = defineSearchSource({
  key: 'services.articles', labelKey: `${KNOWLEDGE_KEY}.title`, order: 20, permission: 'huvela.self.use',
  search: (ctx, { folded, limit }) => searchArticles(ctx, { folded, limit }),
});
const home = defineHomeCard({
  id: 'services.articles-review', order: 225, permission: SERVICES_HANDLE,
  visible: async ctx => (await reviewItems(ctx, {})).length > 0,
  data: async ctx => ({ count: (await reviewItems(ctx, {})).length }),
});
export const articleCategory = defineCatalogKind({ key: 'services.article_category', labelKey: `${KNOWLEDGE_KEY}.category` });
const subscriber: Subscriber<z.infer<typeof policyPublished.data>> = {
  name: 'services.flagArticlePolicy',
  handle: (ctx, event) =>
    onArticlePolicyPublished(ctx, { ...event.data, occurredAt: event.occurredAt }),
};

export function registerKnowledge(): void {
  subjectKinds.register(articleKind, 'services');
  registerCatalogKind(articleCategory);
  registerSearchSource(source);
  registerHomeCard(home);
  subscribe(policyPublished, subscriber);
}
