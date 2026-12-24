/**
 * The responses of the Directory's routes as the screens read them (they mirror the server's
 * types; client code never imports `server/`), and small pure helpers of the group.
 */

export const DIRECTORY_KINDS = ['employee', 'intern', 'officer', 'contractor', 'external_worker'] as const;
export type DirectoryKind = (typeof DIRECTORY_KINDS)[number];

export const DIRECTORY_SCOPES = ['organization', 'legal_entity'] as const;
export type DirectoryScope = (typeof DIRECTORY_SCOPES)[number];

/** The People settings keys of the group. */
export const DIRECTORY_SCOPE = 'directory.scope';
export const LISTED_KINDS = 'directory.listed_kinds';

/** The Visibility tab of the Person Record. */
export const VISIBILITY_TAB = 'directory.visibility';

export type CardManager
  = | { readonly kind: 'person'; readonly personId: string; readonly name: string; readonly initials: string }
    | { readonly kind: 'restricted' };

export interface PublishedFields {
  readonly pronouns?: string;
  readonly birthday?: { readonly month: number; readonly day: number };
  readonly personalPhone?: string;
  readonly about?: string;
  readonly languages?: readonly { readonly code: string; readonly level: string | null }[];
  readonly links?: readonly { readonly label: string; readonly url: string }[];
  readonly photoUrl?: string;
}

export interface CardRelationship {
  readonly relationshipId: string;
  readonly legalEntityName: string;
  readonly badge: DirectoryKind | null;
  readonly jobTitle: string | null;
  readonly unitId: string | null;
  readonly unitName: string | null;
  readonly manager: CardManager | null;
  readonly workEmail: string | null;
  readonly workPhone: string | null;
  readonly workCity: string | null;
  /** The External Party of a contractor or an external worker. */
  readonly externalPartyName: string | null;
}

export interface DirectoryCard {
  readonly personId: string;
  readonly name: string;
  readonly initials: string;
  readonly relationships: readonly CardRelationship[];
  readonly published: PublishedFields;
}

/** `GET /api/huvela/ui/people/directory`. */
export interface DirectoryPage {
  readonly on: string;
  readonly items: readonly DirectoryCard[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  /** Whether the viewer is linked to a Person; an unlinked viewer sees only whom their Grants reach. */
  readonly viewerLinked: boolean;
}

/** `GET /api/huvela/ui/people/directory/cards/[personId]`. */
export interface DirectoryCardView extends DirectoryCard {
  readonly on: string;
}

/** One suggestion of `GET /api/huvela/ui/people/directory/typeahead`. */
export interface TypeaheadItem {
  readonly photoUrl?: string;
  readonly personId: string;
  readonly relationshipId: string;
  readonly name: string;
  readonly initials: string;
  readonly badge: DirectoryKind | null;
  readonly externalPartyName: string | null;
  readonly jobTitle: string | null;
  readonly unitName: string | null;
}

/** One card of `GET /api/huvela/ui/people/directory/incoming`. */
export interface IncomingCard {
  readonly personId: string;
  readonly name: string;
  readonly initials: string;
  readonly jobTitle: string | null;
  readonly startDate: string;
  readonly kind: 'hire' | 'transfer';
}

export interface ChartPerson {
  readonly kind: 'person';
  readonly personId: string;
  readonly relationshipId: string;
  readonly name: string;
  readonly initials: string;
  readonly jobTitle: string | null;
  readonly badge: DirectoryKind | null;
}

export interface ChartPlaceholder {
  readonly kind: 'restricted';
}

export type ChartSlot = ChartPerson | ChartPlaceholder;

export interface ChartUnit {
  readonly id: string;
  readonly name: string;
  readonly parentId: string | null;
  readonly level: number;
  readonly childCount: number;
  readonly expanded: boolean;
  readonly head: ChartSlot | null;
  readonly vacant: boolean;
  readonly acting: ChartSlot | null;
  readonly inheritedManager: ChartSlot | null;
  readonly members: readonly ChartSlot[];
}

export interface ChartEdge {
  readonly from: ChartPerson;
  readonly to: ChartPerson;
}

export type OrgChartMode = 'units' | 'people';

/** One node of the people view: a person, or the ghost of a restricted one with an opaque id. */
export interface ReportNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly slot: ChartSlot;
  readonly unitName: string | null;
  readonly level: number;
  /** Direct reports in the viewer's scope, however many the window shows. */
  readonly childCount: number;
}

export interface ReportsWindow {
  readonly focusId: string | null;
  readonly nodes: readonly ReportNode[];
  readonly dottedLines: readonly ChartEdge[] | null;
}

/** What happens to the unit tree on one date: how many units open, change or close. */
export interface TreeChange {
  readonly on: string;
  readonly opens: number;
  readonly changes: number;
  readonly closes: number;
}

/** `GET /api/huvela/ui/people/directory/chart`. */
export interface OrgChartView {
  /** The date the chart shows. */
  readonly on: string;
  /** The Directory's today, for the "as of" control. */
  readonly today: string;
  readonly view: OrgChartMode;
  readonly rootUnitId: string | null;
  readonly focusPersonId: string | null;
  readonly path: readonly { readonly id: string; readonly name: string }[];
  readonly units: readonly ChartUnit[];
  readonly dottedLines: readonly ChartEdge[] | null;
  /** The people view's reporting lines; `null` in the units view. */
  readonly reports: ReportsWindow | null;
  /** Every date the unit structure changes on, earliest first. */
  readonly changes: readonly TreeChange[];
  /** Whether the viewer is linked to a Person; an unlinked viewer sees only whom their Grants reach. */
  readonly viewerLinked: boolean;
}

export type RestrictionState = 'scheduled' | 'in_force' | 'ended' | 'lifted';

export interface RestrictionView {
  readonly id: string;
  readonly personId: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly liftedOn: string | null;
  readonly reason: string | null;
  readonly liftReason: string | null;
  readonly setBy: string | null;
  readonly liftedBy: string | null;
  readonly createdAt: string;
  readonly version: number;
  readonly state: RestrictionState;
}

/** `GET /api/huvela/ui/people/directory/restrictions`. */
export interface RestrictionsView {
  readonly on: string;
  readonly items: readonly RestrictionView[];
}

/** The sub-units of a unit in a chart window, in the order the server gave them. */
export function childrenOf(units: readonly ChartUnit[], parentId: string): ChartUnit[] {
  return units.filter(unit => unit.parentId === parentId);
}

/** The units of a chart window with no parent in the window: the root, or every top unit. */
export function rootsOf(units: readonly ChartUnit[]): ChartUnit[] {
  const ids = new Set(units.map(unit => unit.id));
  return units.filter(unit => unit.parentId === null || !ids.has(unit.parentId));
}

/** How many people a unit shows (head, acting holder and members, placeholders included). */
export function headcountOf(unit: ChartUnit): number {
  return (unit.head ? 1 : 0) + (unit.acting ? 1 : 0) + unit.members.length;
}

/** The first relationship of a card that carries a badge, for a single badge beside the name. */
export function badgeOf(card: DirectoryCard): DirectoryKind | null {
  return card.relationships.find(item => item.badge !== null)?.badge ?? null;
}

/** A birthday as day and month, in the reader's language, never with a year. */
export function birthdayText(birthday: { month: number; day: number }, locale: string): string {
  // A leap year, so 29 February formats; the year is never shown.
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, birthday.month - 1, birthday.day)));
}
