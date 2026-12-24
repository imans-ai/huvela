/**
 * Client entry point of the `access` kernel module (ADR 0008). Never imports `server/`
 * (ADR 0010); the response types in `./forms` and `./catalogue` mirror the routes under
 * `/api/huvela/ui/access/`.
 *
 * - The gate: `useAccess()` gives the viewer's own access (with their Actor Stage),
 *   `mayUse(capability)`, which hides what would surely be empty, and `mayOpen(permission)`, which
 *   a landing passes as `opens` so a pre-hire or a former worker sees only the rows their stage
 *   opens (every record is still decided by the server).
 * - Reads: `useProfiles`, `useProfile`, `useCapabilityCatalogue` (the catalogue joined with the
 *   Manifest's labels and groups, and the presets), `useGrantPage` (search, filters and paging of
 *   the Grants list), `useGrantDetail`, `useLinks`, `useSeenUsers`, `usePeopleSearch`;
 *   `useUserSearch` (a page of users for a list state, `USER_FILTERS`) and `useUserGrants`.
 * - Changes: `useEnd(record)` ends a Grant, a break-glass or a link after a confirmation;
 *   `useProfileActions()` duplicates a profile or retires one of the Organization's own.
 * - The profile editor: `useProfileEditor(id | null)` holds its state and actions; a page renders
 *   `ProfileEditor` in its body and `ProfileEditorBar` in its footer. Inside it, the
 *   `CapabilityPicker` and `PresetPicker`. Pure rules: `coherence` and the others of `./catalogue`.
 * - The lists: `ProfileCard` (the card grid), `GrantDetail` (the read-only Grant), and the Grants
 *   list's URL state (`grantListFromQuery`, `grantListQuery`).
 * - Forms: `GrantForm`, `LinkForm` (slideovers), and `BreakGlassForm`.
 *   `UserDetail`: one user's Person link and Grants, for the users list.
 * - Home: the first administrator claim. The opt-in demo plugin supplies the personas card.
 */
import { defineHomeCard } from '../screens';
import ClaimCard from './ClaimCard.vue';

export {
  USER_FILTERS, useAccess, useCapabilityCatalogue, useEnd, useGrantDetail, useGrantPage, useLinks, usePeopleSearch, useProfile, useProfileActions,
  useProfiles, useSeenUsers, useUserGrants, useUserSearch,
} from './queries';
export type { EditorCatalogue } from './queries';
export { PROFILES_PATH, useProfileEditor } from './editor';
export type { EditorData, ProfileEditorState } from './editor';
export { DATA_CLASSES, DEFAULT_PROFILE_KEYS, GRANT_FILTERS, mayUse, profileKeyLabel, profileName, stageOpens } from './forms';
export type {
  ActorStage, DataClass, GrantDetailRow, GrantFilterState, GrantKind, GrantPage, GrantRow, GrantState, LinkRow, MyAccess, PersonMatch, PersonaRow, ProfileDetailRow, ProfileRow, ProfileState,
  ProfileVersionRow, SeenUserRow,
} from './forms';
export { applyFixes, buildCatalogue, catalogueGroups, coherence, groupState } from './catalogue';
export type { Capability, CapabilityGroup, CoherenceIssue, ProfilePreset } from './catalogue';
export {
  EMPTY_GRANT_FILTERS, GRANT_KINDS, GRANT_PAGE_SIZES, activeFilterCount, areaName, grantDays, grantListFromQuery, grantListQuery,
} from './grant-list';
export type { GrantFilters, GrantListState } from './grant-list';
export { default as BreakGlassForm } from './BreakGlassForm.vue';
export { default as CapabilityPicker } from './CapabilityPicker.vue';
export { default as GrantDetail } from './GrantDetail.vue';
export { default as GrantForm } from './GrantForm.vue';
export { default as LinkForm } from './LinkForm.vue';
export { default as PresetPicker } from './PresetPicker.vue';
export { default as ProfileCard } from './ProfileCard.vue';
export { default as ProfileEditor } from './ProfileEditor.vue';
export { default as ProfileEditorBar } from './ProfileEditorBar.vue';
export { default as UserDetail } from './UserDetail.vue';

export const homeCards = [
  defineHomeCard({ id: 'access.claim', component: ClaimCard }),
];
