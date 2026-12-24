/**
 * The shape the feed route answers, mirrored for the client. Kept in step with
 * `server/areas/intranet/feed/feed.ts`.
 */
import type { PublicationCard } from '../publications/types';

export const FEED_TABS = ['all', 'official', 'spaces'] as const;
export type FeedTab = (typeof FEED_TABS)[number];

export interface ExternalCard {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly href?: string;
  readonly publishedAt: string;
}

export interface FeedPage {
  readonly tab: FeedTab;
  /** The reader's pending Read Confirmation Requests, by due date, three at most. */
  readonly confirmations: readonly PublicationCard[];
  /** How many more are pending, listed under My confirmations. */
  readonly moreConfirmations: number;
  readonly pins: readonly PublicationCard[];
  readonly items: readonly PublicationCard[];
  readonly entries?: readonly ExternalCard[];
  readonly highlights?: readonly { id: string; title: string; labelKey: string }[];
  readonly boardRemovals?: readonly { id: string; reason: string; version: number }[];
  readonly next: string | null;
  readonly spaces: readonly { readonly id: string; readonly name: string; readonly builtIn: boolean }[];
}

/** A Home card's line. */
export interface HomeLine {
  readonly id: string;
  readonly title: string;
  readonly issuer: string | null;
  readonly priority: 'normal' | 'important';
  readonly pinned: boolean;
  readonly publishedAt: string;
}

/** Appends a later page to the cards already shown, dropping any card already there. */
export function appendPage(shown: readonly PublicationCard[], page: readonly PublicationCard[]): PublicationCard[] {
  const seen = new Set(shown.map(card => card.id));
  return [...shown, ...page.filter(card => !seen.has(card.id))];
}
