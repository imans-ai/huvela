/**
 * What the worklist, requester panel, Reply Template and routing routes answer, mirrored for the
 * screens (client code never imports `server/`).
 */
import type { ListFilterSpec, ListFilters } from '../../../kernel/screens';
import type { ServiceText } from '../offer/types';
import type { DeskState, HoldReason, LocalizedText, RequestOrigin } from '../requests/types';

export const WORKLIST_VIEWS = ['mine', 'unassigned', 'waiting', 'on_hold', 'due_today', 'overdue', 'to_tell', 'routing_gaps', 'all'] as const;
export type WorklistView = (typeof WORKLIST_VIEWS)[number];

export const WORKLIST_STATES = ['open', 'waiting_requester', 'on_hold', 'resolved'] as const;
export const REQUEST_ORIGINS = ['portal', 'counter', 'phone', 'paper', 'manager', 'kiosk'] as const;

/** The worklist's filters, in the URL. */
export const WORKLIST_FILTERS = {
  service: { kind: 'values' },
  category: { kind: 'values' },
  desk: { kind: 'values' },
  state: { kind: 'values' },
  legalEntity: { kind: 'values' },
  origin: { kind: 'values' },
  assignee: { kind: 'value' },
  priority: { kind: 'values' },
} as const satisfies ListFilterSpec;
export type WorklistFilters = ListFilters<typeof WORKLIST_FILTERS>;

export interface WorklistRow {
  readonly id: string;
  readonly protocol: string;
  /** `null` on a routing gap of a restricted request. */
  readonly labels: LocalizedText | null;
  readonly category: string | null;
  readonly restricted: boolean;
  readonly state: DeskState;
  readonly holdReason: HoldReason | null;
  readonly newMessage: boolean;
  readonly priority?: 'normal' | 'urgent' | null;
  readonly targetStatus?: 'due_today' | 'overdue' | null;
  /** `null` on a routing gap the viewer cannot read. */
  readonly requesterName: string | null;
  readonly desk: { readonly key: string; readonly name: string };
  readonly legalEntityName: string;
  readonly origin: RequestOrigin;
  readonly assignee: { readonly personId: string; readonly name: string; readonly away: boolean } | null;
  readonly toTell: number;
  readonly uncovered: boolean;
  readonly readable: boolean;
  readonly submittedAt: string;
  readonly updatedAt: string;
}

/** `GET /api/huvela/ui/services/worklist`. */
export interface WorklistPage {
  readonly items: readonly WorklistRow[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly view: WorklistView;
  readonly lead: boolean;
  readonly options: {
    readonly services: readonly { readonly key: string; readonly labels: LocalizedText; readonly category: string }[];
    readonly desks: readonly { readonly key: string; readonly name: string }[];
    readonly legalEntities: readonly { readonly id: string; readonly name: string }[];
    readonly assignees: readonly { readonly personId: string; readonly name: string }[];
  };
}

/** `GET /api/huvela/ui/services/desk/requests/[id]/panel`. */
export interface ContactPreferenceView {
  readonly method: 'in_app' | 'in_person' | 'phone' | 'via_supervisor';
  readonly note: string | null;
  readonly version: number;
}

export interface RequesterPanelView {
  readonly bulletins: readonly import('../offer').BulletinView[];
  readonly contactPreference: ContactPreferenceView | null;
  readonly personId: string;
  readonly name: string;
  readonly employment: {
    readonly kind: string;
    readonly registrationNumber: string | null;
    readonly legalEntityName: string;
    readonly establishmentName: string | null;
    readonly jobTitle: string | null;
    readonly managerName: string | null;
    readonly away: boolean;
  } | null;
  readonly requests: readonly {
    readonly id: string;
    readonly protocol: string;
    readonly labels: LocalizedText;
    readonly restricted: boolean;
    readonly state: DeskState;
    readonly deskName: string;
    readonly submittedAt: string;
  }[];
  readonly sources: readonly {
    readonly sourceId: string;
    readonly labelKey: string;
    readonly rows: readonly { readonly id: string; readonly reference?: string | null; readonly title: ServiceText; readonly to: string }[];
  }[];
}

export const TEMPLATE_LOCALES = ['pt-br', 'en', 'es'] as const;
export type TemplateLocale = (typeof TEMPLATE_LOCALES)[number];
export const TEMPLATE_FIELDS = ['person_name', 'protocol', 'service', 'agent_name'] as const;

/** `GET /api/huvela/ui/services/desk/requests/[id]/templates`. */
export interface FilledTemplate {
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  readonly text: string;
}

export interface ReplyTemplateView {
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  readonly body: string;
  readonly retired: boolean;
  readonly version: number;
}

/** `GET /api/huvela/ui/services/reply-templates`. */
export interface ReplyTemplatesView {
  readonly desks: readonly { readonly key: string; readonly name: string }[];
  readonly deskKey: string | null;
  readonly items: readonly ReplyTemplateView[];
}

export interface SaveTemplateInput {
  readonly deskKey: string;
  readonly key: string;
  readonly locale: TemplateLocale;
  readonly title: string;
  readonly body: string;
  readonly retired?: boolean;
}

export interface RoutingCondition {
  readonly legalEntityId?: string;
  readonly establishmentId?: string;
  readonly country?: string;
}

export interface ServiceRoutingView {
  readonly serviceKey: string;
  readonly labels: LocalizedText;
  readonly restricted: boolean;
  readonly defaultDesk: string | null;
  readonly rules: readonly { readonly when: RoutingCondition; readonly desk: string }[];
  readonly version: number;
}

/** `GET /api/huvela/ui/services/routing`. */
export interface ServiceRoutingList {
  readonly items: readonly ServiceRoutingView[];
  readonly places: {
    readonly desks: readonly { readonly key: string; readonly name: string; readonly memberList: boolean }[];
    readonly legalEntities: readonly { readonly id: string; readonly name: string; readonly country: string }[];
    readonly establishments: readonly { readonly id: string; readonly legalEntityId: string; readonly name: string }[];
  };
}

/** `GET /api/huvela/ui/services/routing/gaps`. */
export interface RoutingGapView {
  readonly serviceKey: string;
  readonly labels: LocalizedText;
  readonly dataClass: string;
  readonly restricted: boolean;
  readonly rule: number | null;
  readonly desk: { readonly key: string; readonly name: string };
  readonly legalEntity: { readonly id: string; readonly name: string };
}
