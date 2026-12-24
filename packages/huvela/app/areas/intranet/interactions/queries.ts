/**
 * The reads and commands of posts, comments, reactions and the Community Guidelines for the
 * screens: one composable per route.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type { AttachmentInput } from '../publications/attachments';
import type { PersonLabel } from '../publications/types';
import type { ComposerView, GuidelinesView, Reaction, ReactionSummary, Saved, TargetRef, ThreadView } from './types';

const BASE = '/api/huvela/ui/intranet';

export function useThread(publicationId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<ThreadView>(() => `${BASE}/threads/${toValue(publicationId)}`);
}

export function useComposer() {
  return useHuvelaQuery<ComposerView>(`${BASE}/composer`);
}

export function useGuidelines() {
  return useHuvelaQuery<GuidelinesView>(`${BASE}/guidelines`);
}

export interface PostInput {
  readonly spaceId?: string | null;
  readonly bodyHtml: string;
  readonly locale?: string | null;
  readonly mentions?: readonly string[];
  /** Its images and files in order; on an edit, absent keeps the current ones. */
  readonly attachments?: readonly AttachmentInput[] | null;
}

export interface CommentInput {
  readonly publicationId: string;
  readonly parentId?: string | null;
  readonly bodyHtml: string;
  readonly mentions?: readonly string[];
  /** Its images and files, fixed once posted. */
  readonly attachments?: readonly AttachmentInput[] | null;
}

/** Every post, comment, reaction and guidelines command the screens send. */
export function useInteractionCommands() {
  return {
    post: useHuvelaCommand<PostInput, Saved>('POST', `${BASE}/posts`),
    comment: useHuvelaCommand<CommentInput, Saved>('POST', `${BASE}/comments`),
    react: useHuvelaCommand<{ target: TargetRef; code: Reaction | null }, ReactionSummary>('POST', `${BASE}/reactions`),
    deleteOwn: useHuvelaCommand<TargetRef, Saved>('POST', `${BASE}/own/delete`),
    restoreOwn: useHuvelaCommand<TargetRef, Saved>('POST', `${BASE}/own/restore`),
    confirmGuidelines: useHuvelaCommand<{ version: number }, GuidelinesView>('POST', `${BASE}/guidelines/confirm`),
  };
}

/** Edits one post or comment of the reader's own. */
export function useEditCommands(id: MaybeRefOrGetter<string>) {
  return {
    post: useHuvelaCommand<PostInput, Saved>('PATCH', () => `${BASE}/posts/${toValue(id)}`),
    comment: useHuvelaCommand<{ bodyHtml: string; mentions?: readonly string[] }, Saved>('PATCH', () => `${BASE}/comments/${toValue(id)}`),
  };
}

/** People the writer may mention: those who can see the content. */
export function useMentionSearch() {
  const fetcher = useScreensFetch();
  return async (input: { text: string; publicationId?: string | null; spaceId?: string | null }): Promise<readonly PersonLabel[]> => {
    if (input.text.trim().length < 2) return [];
    const found = await fetcher(`${BASE}/mentions`, { query: { text: input.text, publicationId: input.publicationId ?? undefined, spaceId: input.spaceId ?? undefined } }) as { items: PersonLabel[] };
    return found.items;
  };
}
