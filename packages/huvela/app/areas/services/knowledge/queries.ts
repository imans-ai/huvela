import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

export const KEY = 'huvela.services.knowledge';
const API = '/api/huvela/ui/services/knowledge';

export interface ArticleSummary {
  key: string;
  locale: string;
  title: string;
  summary: string;
  href: string;
  versionId: string;
  revision: number;
  fallback: boolean;
  lastReviewedAt: string;
}

export interface ArticleDetail extends ArticleSummary {
  html: string;
  policyChangedAt: string | null;
  policyLinks: { title: string | null; href: string }[];
}

export interface Edition {
  locale: string;
  state: 'draft' | 'in_review' | 'published' | 'expired';
  title: string;
  summary: string;
  body: string;
  changeNote: string;
  keywords: string[];
  reviewBy: string | null;
  validUntil: string | null;
}

export interface ManagedArticle {
  key: string;
  version: number;
  retired: boolean;
  canPublish: boolean;
  published: boolean;
  readers: 'everyone' | 'managers' | 'desk';
  stages: string[];
  category: string | null;
  serviceKeys: string[];
  policyIds: string[];
  featured: boolean;
  editions: Edition[];
}

export function usePublished(query: () => { locale: string; serviceKey?: string; relationshipId?: string; after?: string; limit?: number }, showEmpty: boolean) {
  return useHuvelaQuery<ArticleSummary[]>(`${API}/published`, { query, isEmpty: rows => showEmpty && rows.length === 0 });
}

export function useArticle(query: () => { key: string; locale: string }) {
  return useHuvelaQuery<ArticleDetail>(`${API}/article`, { query });
}

export function useManage(query: () => { key?: string; after?: string; limit?: number }) {
  return useHuvelaQuery<ManagedArticle[]>(`${API}/articles`, { query, isEmpty: rows => rows.length === 0 });
}

export function useArticleReview() {
  return useHuvelaQuery<{ key: string; locale: string; reason: string; title: string; on: string }[]>(`${API}/review-items`, { isEmpty: rows => rows.length === 0 });
}

type Ref = { key: string; locale: string };
type Version = { version: number; emailWarning?: boolean };
type Feedback = Ref & { versionId: string };

export function useArticleFeedback() {
  return {
    feedback: useHuvelaCommand<Feedback & { helpful: boolean; comment?: string }, { recorded: boolean }>('POST', `${API}/feedback`),
    answered: useHuvelaCommand<Feedback, { recorded: boolean }>('POST', `${API}/answered`),
  };
}

export function useArticleEditor() {
  return {
    draft: useHuvelaCommand<Ref & { desk?: string; title: string; summary: string; body: string; changeNote: string; keywords: string[] }, Version>('PUT', `${API}/draft`),
    submit: useHuvelaCommand<Ref, Version>('POST', `${API}/submit`),
    publish: useHuvelaCommand<Ref & { reviewBy: string; validUntil: string | null }, Version>('POST', `${API}/publish`),
    retire: useHuvelaCommand<{ key: string }, Version>('POST', `${API}/retire`),
    settings: useHuvelaCommand<{ key: string; readers: ManagedArticle['readers']; stages: string[]; category: string | null; serviceKeys: string[]; policyIds: string[]; featured: boolean; audience?: unknown }, Version>('PUT', `${API}/settings`),
  };
}
