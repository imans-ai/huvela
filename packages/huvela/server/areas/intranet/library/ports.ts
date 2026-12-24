import type { OperationContext } from '../../../kernel/http';

export interface PublishedArticle {
  readonly key: string;
  readonly title: string;
  readonly summary: string;
  readonly href: string;
}

/** Services owns Articles and applies its own current-version and Audience rule for this viewer. */
export type PublishedArticles = (ctx: OperationContext, input: { readonly locale?: string }) => Promise<readonly PublishedArticle[]>;

let provider: PublishedArticles | undefined;

export function registerPublishedArticles(read: PublishedArticles): () => void {
  const previous = provider;
  provider = read;
  return () => {
    if (provider === read) provider = previous;
  };
}

export function publishedArticles(ctx: OperationContext, input: Parameters<PublishedArticles>[1]) {
  return provider?.(ctx, input) ?? Promise.resolve([]);
}
