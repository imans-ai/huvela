/**
 * Operation group `interactions` of the `intranet` area, client side: the post composer, one post's
 * view, the comment thread, the reactions, the mention picker and the Community Guidelines, with
 * their composables. Re-exported by the area's client entry. Never imports `server/`.
 */
export { useComposer, useEditCommands, useGuidelines, useInteractionCommands, useMentionSearch, useThread } from './queries';
export type { CommentInput, PostInput } from './queries';
export { REACTIONS, guidelinesFailure } from './types';
export type { CommentView, ComposerView, GuidelinesView, PostState, Reaction, ReactionSummary, TargetRef, ThreadView } from './types';
export { default as CommentThread } from './CommentThread.vue';
export { default as GuidelinesSlideover } from './GuidelinesSlideover.vue';
export { default as MentionPicker } from './MentionPicker.vue';
export { default as PostComposer } from './PostComposer.vue';
export { default as PostView } from './PostView.vue';
export { default as ReactionBar } from './ReactionBar.vue';
export { default as PollPanel } from './PollPanel.vue';
