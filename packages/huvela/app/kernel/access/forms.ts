/**
 * The pure part of the access screens: what the routes answer (client code never imports server
 * types, ADR 0010), the form states and how they become route input, the client schemas of the same
 * shape as the routes', and the gate rule of `useAccess`. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

/** The closed list of Data Classes, in the order the screens show them. */
export const DATA_CLASSES = [
  'directory', 'employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'performance', 'recruitment', 'disciplinary',
  'health_occupational', 'health_clinical', 'protected', 'whistleblowing_identity', 'payroll_restricted', 'compensation_planning', 'candidate_pay',
  'talent', 'development', 'internal_content', 'intranet_activity',
] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

export type GrantKind = 'standard' | 'temporary' | 'break_glass';
export type GrantState = 'scheduled' | 'in_force' | 'expired' | 'ended';
export const GRANT_FILTERS = ['current', 'in_force', 'scheduled', 'expired', 'ended', 'all'] as const;
export type GrantFilterState = (typeof GRANT_FILTERS)[number];

export interface ProfileVersionRow {
  readonly id: string;
  readonly number: number;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  readonly note: string | null;
  readonly createdAt: string;
}

export type ProfileState = 'in_force' | 'retired';

/** `GET /api/huvela/ui/access/profiles` (one item). */
export interface ProfileRow {
  readonly id: string;
  readonly key: string;
  readonly labelKey: string | null;
  readonly name: string | null;
  /** A customer's profile's description; a default profile's is copy (`<labelKey>_description`). */
  readonly description: string | null;
  readonly isDefault: boolean;
  readonly state: ProfileState;
  readonly retiredAt: string | null;
  readonly version: number;
  readonly current: ProfileVersionRow;
  readonly grantsInForce: number;
}

/** `GET /api/huvela/ui/access/profiles/[id]`. */
export interface ProfileDetailRow extends ProfileRow {
  /** Newest first. */
  readonly versions: readonly ProfileVersionRow[];
}

/** `GET /api/huvela/ui/access/grants` (one item). */
export interface GrantRow {
  readonly id: string;
  readonly userId: string;
  readonly userName: string | null;
  readonly profile: { readonly id: string; readonly key: string; readonly labelKey: string | null; readonly name: string | null; readonly version: number };
  readonly kind: GrantKind;
  readonly legalEntityIds: readonly string[] | null;
  readonly unitIds: readonly string[] | null;
  readonly justification: string | null;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly reason: string;
  readonly grantedBy: string;
  readonly endedAt: string | null;
  readonly endReason: string | null;
  readonly state: GrantState;
  readonly version: number;
  /** A Grant issued by an area command: the area (its module folder) and the record it is bound to; null: given in Settings. */
  readonly issuedBy: { readonly area: string; readonly resource: { readonly kind: string; readonly id: string } } | null;
  /** The population kind of an area Grant; null: Legal Entities and units only. */
  readonly populationKind: string | null;
}

/** `GET /api/huvela/ui/access/grants`: one page. */
export interface GrantPage {
  readonly items: readonly GrantRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** `GET /api/huvela/ui/access/grants/[id]`. */
export interface GrantDetailRow extends GrantRow {
  readonly grantedByName: string | null;
  readonly grantedAt: string;
  readonly endedBy: string | null;
  readonly endedByName: string | null;
  /** null: every Legal Entity. */
  readonly legalEntities: readonly { readonly id: string; readonly name: string }[] | null;
}

/** `GET /api/huvela/ui/access/links` (one item). */
export interface LinkRow {
  readonly id: string;
  readonly userId: string;
  readonly userName: string | null;
  readonly personId: string;
  readonly personName: string | null;
  readonly linkedAt: string;
  readonly linkedBy: string;
  readonly reason: string | null;
  readonly version: number;
}

/** `GET /api/huvela/ui/access/users` (one item). */
export interface SeenUserRow {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly grants: number;
  /** The link in force, to end it with its version. */
  readonly link: { readonly id: string; readonly version: number; readonly linkedAt: string; readonly reason: string | null } | null;
}

/** `GET /api/huvela/ui/access/people` (one item). */
export interface PersonMatch {
  readonly personId: string;
  readonly relationshipId: string | null;
  readonly displayName: string;
}

/** `GET /api/huvela/ui/access/personas` (one item). */
export interface PersonaRow {
  readonly key: string;
  readonly userId: string;
  readonly name: string;
  readonly personId: string | null;
  readonly personName: string | null;
  readonly current: boolean;
}

/** The Actor Stage of a linked viewer (ADR 0081). */
export type ActorStage = 'pre_hire' | 'worker' | 'former';

/** `GET /api/huvela/ui/access/me`. */
export interface MyAccess {
  readonly userId: string | null;
  readonly person: { readonly id: string; readonly name: string | null } | null;
  /** `null` when the viewer is linked to no Person. */
  readonly stage: ActorStage | null;
  /** Under `pre_hire` or `former`, the only capabilities the stage opens; `null` when no stage confines the viewer. */
  readonly stageCapabilities: readonly string[] | null;
  readonly managesSomeone: boolean;
  readonly grants: readonly GrantRow[];
  readonly grantCapabilities: readonly string[];
  readonly grantOnly: readonly string[];
  readonly canClaim: boolean;
  readonly canBreakGlass: boolean;
  readonly demo: boolean;
}

/**
 * Whether the viewer's Actor Stage opens a capability (or a page or navigation row under that
 * Permission): always for a worker and for a viewer linked to no Person; under `pre_hire` and
 * `former` only what the stage opens. Unknown until the viewer's access has loaded.
 */
export function stageOpens(access: MyAccess | undefined, capability: string): boolean {
  if (!access) return false;
  return access.stageCapabilities === null || access.stageCapabilities.includes(capability);
}

/**
 * Whether a screen should offer what needs `capability` over someone: the Host Permission, the
 * viewer's stage, and a rule that can reach anyone (a Grant naming it, or the viewer's own record or
 * team for a capability no Grant must name). The server decides each record; this only hides what
 * would surely be empty.
 */
export function mayUse(access: MyAccess | undefined, capability: string, can: (code: string) => boolean): boolean {
  if (!access || !can(capability) || !stageOpens(access, capability)) return false;
  if (access.grantCapabilities.includes(capability)) return true;
  return !access.grantOnly.includes(capability) && (access.person !== null || access.managesSomeone);
}

/** The name a profile is shown by: its copy for a default profile, its own name otherwise. */
export function profileName(profile: { labelKey: string | null; name: string | null }, t: (key: string) => string): string {
  return profile.labelKey ? t(profile.labelKey) : profile.name ?? '';
}

/** The keys of the default Access Profiles, which have a label in every locale (`huvela.access.profiles.defaults.<key>`). */
export const DEFAULT_PROFILE_KEYS = [
  'employee', 'manager', 'hr_generalist', 'payroll_analyst', 'recruiter', 'health_professional', 'privacy_officer', 'administrator',
] as const;

/** The label of an Access Profile known only by its key (as a route rule holds it): the copy of a default profile, else the key. */
export function profileKeyLabel(key: string, t: (key: string) => string): string {
  return (DEFAULT_PROFILE_KEYS as readonly string[]).includes(key) ? t(`huvela.access.profiles.defaults.${key}`) : key;
}

/** The profile editor's form: what the route takes, the name and description only for a customer's own profile. */
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(1000),
  capabilities: z.array(z.string()).min(1),
  dataClasses: z.array(z.enum(DATA_CLASSES)),
  note: z.string().max(500),
});
export type ProfileFormState = z.infer<typeof profileSchema>;

/** The editor's state for a profile (its current version), or a new one. */
export function profileFormState(profile: ProfileRow | null, name: string): ProfileFormState {
  return {
    name,
    description: profile?.description ?? '',
    capabilities: [...(profile?.current.capabilities ?? [])],
    dataClasses: [...(profile?.current.dataClasses ?? [])],
    note: '',
  };
}

/** What `POST /profiles` (create) or `POST /profiles/[id]/versions` (edit) takes; a default profile sends no name or description. */
export function profileInput(state: ProfileFormState, isDefault: boolean) {
  const content = { capabilities: [...state.capabilities], dataClasses: [...state.dataClasses], note: state.note.trim() || null };
  return isDefault ? content : { ...content, name: state.name.trim(), description: state.description.trim() || null };
}

export const grantSchema = z.object({
  userId: z.string().min(1),
  profileId: z.string().min(1),
  kind: z.enum(['standard', 'temporary']),
  everyLegalEntity: z.boolean(),
  legalEntityIds: z.array(z.string()),
  justification: z.string().max(2000),
  from: z.string(),
  until: z.string(),
  reason: z.string().trim().min(1).max(2000),
}).refine(state => state.everyLegalEntity || state.legalEntityIds.length > 0, { path: ['legalEntityIds'] })
  .refine(state => state.kind !== 'temporary' || state.until !== '', { path: ['until'] });
export type GrantFormState = z.infer<typeof grantSchema>;

export function grantState(): GrantFormState {
  return { userId: '', profileId: '', kind: 'standard', everyLegalEntity: false, legalEntityIds: [], justification: '', from: '', until: '', reason: '' };
}

export function grantInput(state: GrantFormState) {
  return {
    userId: state.userId,
    profileId: state.profileId,
    kind: state.kind,
    legalEntityIds: state.everyLegalEntity ? null : state.legalEntityIds,
    justification: state.justification.trim() || null,
    from: state.from || null,
    until: state.until || null,
    reason: state.reason.trim(),
  };
}

/** Whether the Grant being written spans more than one Legal Entity (it then needs a justification). */
export function spansEntities(state: Pick<GrantFormState, 'everyLegalEntity' | 'legalEntityIds'>, legalEntityCount: number): boolean {
  return state.everyLegalEntity ? legalEntityCount > 1 : state.legalEntityIds.length > 1;
}

export const linkSchema = z.object({
  userId: z.string().min(1),
  personId: z.string().min(1),
  reason: z.string().max(2000),
});
export type LinkState = z.infer<typeof linkSchema>;

export const breakGlassSchema = z.object({
  reason: z.string().trim().min(10).max(2000),
  hours: z.number().int().min(1).max(8),
});
export type BreakGlassState = z.infer<typeof breakGlassSchema>;
