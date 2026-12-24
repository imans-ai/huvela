/**
 * Operation group `spaces` of the `intranet` area, server side (ADR 0141, ADR 0143), re-exported by
 * the area's entry point.
 *
 * - Reads: `spaces(ctx, { view: 'mine' | 'all' })`, `space(ctx, { id })`.
 * - Commands: `saveSpace` (a Rule-bound Space: name, description, bound unit, Audience; send the
 *   version when editing), under `huvela.intranet.spaces_manage`.
 * - The Company Space is built in: one per Organization, made by the reference defaults or on
 *   first use.
 *
 * Hidden: membership as an Audience evaluated at read time (nobody joins or leaves), the derived
 * owner (the Unit Head of the bound unit on the day), the default Audience of a bound unit (the unit
 * with its descendants), and an unchanged Audience kept as the same version.
 */
export { saveSpace, space, spaces, spacesAdmin } from './spaces';
export { appointRepresentative, createRepresentativeBoard, endAppointment, endLeaverAppointments, representativeBoards } from './boards';
export { boardRemoved, decideBoardRemoval } from './board-removal';
export { archiveSpace, createSpace, decideJoinRequest, decideSpaceRequest, invite, join, leave, setCommunityCreation, setSpaceLevel, setSpaceMemberList, setSpaceRole } from './communities';
export { onCommunityPersonChanged } from './communities';
export { registerCommunityWork } from './registration';
export type { SaveSpaceInput, SpaceView, SpacesView } from './spaces';
export { SPACE_STATES } from './schema';
export type { SpaceState } from './schema';
export { registerSpaces } from '../publications/registration';
export * as spacesInputs from './inputs';
