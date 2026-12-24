/**
 * The client registry of Inbox renderers: an owner of Inbox items registers,
 * from its own client entry, how the Inbox draws and approves them. An item whose source has no
 * renderer gets the Inbox's default pane. Pure: no Nuxt, no Vue runtime.
 *
 * ```ts
 * import { inboxRenderers } from '../inbox';
 * import ReviewWorkPane from './ReviewWorkPane.vue';
 *
 * inboxRenderers.register({ source: 'performance.review_work', pane: ReviewWorkPane });
 * ```
 *
 * - `pane`: the component drawn in the reading pane (and, on a phone, as the one item shown). It
 *   receives the item as its `item` prop (with the source's `detail`) and emits `acted` once the
 *   owner's own command has acted on it, so the Inbox reads its list and the badge again and moves
 *   to the next item. The owner's decision form stays the owner's.
 * - `bulkApprovable`: the source's items can be approved with no input, so they get a checkbox and
 *   one-tap approval. `approval(item)` then says which owner route approves this item and with what
 *   (or `null` when this one item needs input after all); the Inbox calls it once per item, each
 *   through the owner's existing decision command, so each decision is validated and audited as a
 *   single one is.
 */
import type { Component } from 'vue';
import type { InboxItem } from './forms';

/** How the owner's decision route approves one item. */
export interface InboxApproval {
  /** The owner's route, under `/api/huvela/ui/`. */
  readonly path: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** The version the item was shown with, checked by the owner's command. */
  readonly expectedVersion?: number;
}

export interface InboxRenderer {
  /** The source key, as the server registered it (`performance.review_work`). */
  readonly source: string;
  /** The reading pane's component. */
  readonly pane?: Component;
  /** Whether the source's items can be approved with no input (a checkbox, one-tap approve). */
  readonly bulkApprovable?: boolean;
  /** For a `bulkApprovable` source: how to approve one item, or `null` when this one needs input. */
  readonly approval?: (item: InboxItem) => InboxApproval | null;
}

export interface InboxRendererRegistry {
  /** Adds a renderer; registering a source again replaces it (a hot reload evaluates the file again). */
  register(renderer: InboxRenderer): void;
  /** The renderer of a source's items, or `null` for the default pane. */
  rendererFor(source: string): InboxRenderer | null;
  /** How to approve this item with no input, or `null` when it cannot be. */
  approvalOf(item: InboxItem): InboxApproval | null;
}

const SOURCE_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;

export function createInboxRendererRegistry(): InboxRendererRegistry {
  const renderers = new Map<string, InboxRenderer>();
  return {
    register(renderer) {
      if (!SOURCE_KEY.test(renderer.source)) throw new Error(`An Inbox renderer names its source as <module>.<snake_case>, not ${renderer.source}`);
      if (renderer.bulkApprovable && !renderer.approval) throw new Error(`The Inbox renderer of ${renderer.source} is bulk approvable: give it approval(item)`);
      renderers.set(renderer.source, renderer);
    },
    rendererFor(source) {
      return renderers.get(source) ?? null;
    },
    approvalOf(item) {
      const renderer = renderers.get(item.source);
      if (!renderer?.bulkApprovable || !renderer.approval) return null;
      return renderer.approval(item);
    },
  };
}

/** The renderers every client entry registers into. */
export const inboxRenderers = createInboxRendererRegistry();
