/**
 * The responses of the `identity/personal-data` routes as the screens read them (they mirror the
 * group's server views; client code never imports `server/`), and pure helpers over them.
 */

export const PERSONAL_DATA_TAB = 'identity-personal-data.personal-data';
export const IMMIGRATION_EXPIRING = 'identity-personal-data.immigration_expiring';
export const POLICY_SECTION = 'identity-personal-data.policies';

export const FIELD_GROUPS = [
  'profile', 'preferred_name', 'pronouns', 'personal_phone', 'emergency_contacts',
  'address', 'names', 'marital_status', 'education', 'nationality', 'personal_email', 'immigration',
  'sex', 'birth',
] as const;
export type FieldGroup = (typeof FIELD_GROUPS)[number];

export const POLICIES = ['direct', 'request', 'hr_only'] as const;
export type Policy = (typeof POLICIES)[number];

export type RequestState = 'draft' | 'submitted' | 'returned' | 'applied' | 'rejected' | 'withdrawn';
export type ChangeKind = 'change' | 'correction';
export type AddressType = 'residential' | 'correspondence';

export const EMERGENCY_RELATIONS = ['spouse', 'partner', 'parent', 'child', 'sibling', 'relative', 'friend', 'other'] as const;
export type EmergencyRelation = (typeof EMERGENCY_RELATIONS)[number];
export const IMMIGRATION_STATUSES = ['permanent_residence', 'temporary_residence', 'work_visa', 'refugee', 'other'] as const;
export type ImmigrationStatus = (typeof IMMIGRATION_STATUSES)[number];
export const LANGUAGE_LEVELS = ['basic', 'intermediate', 'advanced', 'native'] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];
export const PUBLICATION_FIELDS = ['pronouns', 'birthday', 'personalPhone', 'about', 'languages', 'links', 'photo'] as const;
export type PublicationField = (typeof PUBLICATION_FIELDS)[number];

export interface ChangeRequest {
  readonly id: string;
  readonly personId: string;
  readonly group: FieldGroup;
  readonly policy: Policy;
  readonly kind: ChangeKind;
  readonly reclassifiedFrom: ChangeKind | null;
  readonly effectiveDate: string;
  readonly proposed: Readonly<Record<string, unknown>> | null;
  readonly note: string | null;
  readonly evidence: readonly string[];
  readonly state: RequestState;
  readonly bySelf: boolean;
  readonly approvalCaseId: string | null;
  readonly decisionComment: string | null;
  readonly createdAt: string;
  readonly submittedAt: string | null;
  readonly decidedAt: string | null;
  readonly appliedAt: string | null;
  readonly version: number;
}

export interface FieldGroupView {
  readonly group: FieldGroup;
  readonly dataClass: 'directory' | 'personal_identity';
  readonly policy: Policy;
  readonly evidenceRequired: boolean;
  readonly revision: string;
  readonly hidden: boolean;
  readonly pending: ChangeRequest | null;
}

export interface Language {
  readonly code: string;
  readonly level: LanguageLevel;
}

export interface ProfileLink {
  readonly label: string;
  readonly url: string;
}

export interface ProfileView {
  readonly preferredName: string | null;
  readonly pronouns: string | null;
  readonly about: string | null;
  readonly languages: readonly Language[];
  readonly links: readonly ProfileLink[];
  readonly hasPhoto: boolean;
  readonly publication: Readonly<Record<PublicationField, boolean>>;
}

export interface ContactView {
  readonly personalEmail: string | null;
  readonly personalPhone: string | null;
  readonly otherPhone: string | null;
  readonly since: string | null;
}

export interface AddressView {
  readonly type: AddressType;
  readonly line1: string;
  readonly line2: string | null;
  readonly district: string | null;
  readonly city: string;
  readonly region: string | null;
  readonly postalCode: string | null;
  readonly country: string;
  readonly since: string;
  readonly next: { readonly from: string; readonly city: string } | null;
}

export interface EmergencyContactView {
  readonly position: number;
  readonly name: string;
  readonly relation: EmergencyRelation;
  readonly phone: string;
  readonly otherPhone: string | null;
}

export interface ImmigrationView {
  readonly status: ImmigrationStatus;
  readonly permitNumber: string | null;
  readonly country: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly expiry: 'valid' | 'expiring' | 'expired';
  readonly hasDocument: boolean;
}

export interface CivilView {
  readonly legalName: string;
  readonly givenNames: string | null;
  readonly familyNames: string | null;
  readonly socialName: string | null;
  readonly sex: 'female' | 'male' | 'unspecified' | null;
  readonly maritalStatus: string | null;
  readonly educationLevel: string | null;
  readonly nationalities: readonly string[];
  readonly birthDate: string | null;
  readonly birthPlace: string | null;
  readonly birthCountry: string | null;
}

export interface PersonalData {
  readonly personId: string;
  readonly on: string;
  readonly groups: readonly FieldGroupView[];
  readonly profile: ProfileView | null;
  readonly contact: ContactView | null;
  readonly addresses: readonly AddressView[] | null;
  readonly emergencyContacts: readonly EmergencyContactView[] | null;
  readonly immigration: readonly ImmigrationView[] | null;
  readonly civil: CivilView | null;
  readonly missingPackFields: readonly (readonly [string, string, string])[];
  readonly requests: readonly ChangeRequest[];
}

export interface MyRelationship {
  readonly id: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly kind: string;
  readonly recordState: string;
  readonly registrationNumber: string | null;
  readonly start: string;
  readonly end: string | null;
}

export interface MyPersonalData extends PersonalData {
  readonly relationships: readonly MyRelationship[];
}

export interface ChangeResult {
  readonly outcome: 'applied' | 'requested';
  readonly request: ChangeRequest;
}

export interface QueueItem extends ChangeRequest {
  readonly personName: string;
  readonly waitingForYou: boolean;
}

export interface ChangeRequestQueue {
  readonly items: readonly QueueItem[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

export interface ChangeRequestDetail {
  readonly request: QueueItem;
  readonly current: PersonalData;
}

export interface FieldGroupPolicy {
  readonly group: FieldGroup;
  readonly dataClass: 'directory' | 'personal_identity';
  readonly defaultPolicy: Policy;
  readonly chosen: Policy | null;
  readonly policy: Policy;
  readonly evidenceRequired: boolean;
  readonly allowed: readonly Policy[];
}

export interface FieldGroupPolicies {
  readonly groups: readonly FieldGroupPolicy[];
  readonly version: number;
}

/** The groups kept in the civil identity of `identity/persons` (staff see them on the Personal tab). */
export const CIVIL_GROUPS: readonly FieldGroup[] = ['names', 'sex', 'birth', 'marital_status', 'education', 'nationality'];

/** The sections of a person's record, each a set of field groups shown together. */
export const RECORD_SECTIONS: readonly { readonly key: string; readonly groups: readonly FieldGroup[] }[] = [
  { key: 'identity', groups: ['names', 'sex', 'birth', 'marital_status', 'education', 'nationality'] },
  { key: 'contact', groups: ['personal_phone', 'personal_email', 'address'] },
  { key: 'emergency', groups: ['emergency_contacts'] },
  { key: 'immigration', groups: ['immigration'] },
  { key: 'profile', groups: ['preferred_name', 'pronouns', 'profile'] },
];

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/** The colour of a request's state. */
export function requestColor(state: RequestState): BadgeColor {
  switch (state) {
    case 'applied':
      return 'success';
    case 'submitted':
      return 'info';
    case 'returned':
      return 'warning';
    case 'rejected':
      return 'error';
    default:
      return 'neutral';
  }
}

/** The icon of a policy, as the person sees it. */
export function policyIcon(policy: Policy): string {
  switch (policy) {
    case 'direct':
      return 'i-lucide-pencil';
    case 'request':
      return 'i-lucide-send';
    case 'hr_only':
      return 'i-lucide-lock';
  }
}

/** A request still waiting on a decision or on the requester. */
export const isOpenRequest = (state: RequestState): boolean => state === 'draft' || state === 'submitted' || state === 'returned';

/** The group's view in a personal-data read. */
export function groupOf(data: Pick<PersonalData, 'groups'>, group: FieldGroup): FieldGroupView | undefined {
  return data.groups.find(item => item.group === group);
}
