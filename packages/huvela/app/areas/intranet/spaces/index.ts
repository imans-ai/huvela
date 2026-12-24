/**
 * Operation group `spaces` of the `intranet` area, client side: the reader's Spaces and one Space
 * (`useSpaces`, `useSpace`), and the form of a Rule-bound Space for `huvela.intranet.spaces_manage`
 * (`SpaceForm`). Re-exported by the area's client entry. Never imports `server/`.
 */
export { useSpace, useSpaceCommands, useSpaces } from './queries';
export type { SpaceInput, SpaceKind, SpaceState, SpaceView } from './types';
export { default as SpaceForm } from './SpaceForm.vue';
