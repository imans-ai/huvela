/**
 * What the catalogue and My requests routes answer, mirrored for the screens (client code never
 * imports `server/`).
 */

export const SERVICE_CATEGORIES = ['my_data', 'time_off', 'pay', 'documents', 'equipment', 'learning', 'health_safety', 'team', 'other'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

export const MY_REQUEST_STATES = ['waiting_for_you', 'in_progress', 'done', 'cancelled'] as const;
export type MyRequestState = (typeof MY_REQUEST_STATES)[number];

export const MY_REQUEST_SCOPES = ['open', 'closed'] as const;
export type MyRequestScope = (typeof MY_REQUEST_SCOPES)[number];

/** A record's own text, or a key of the owning module's locale file with its parameters. */
export type ServiceText = string | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> };

/** One Service as the person sees it (`GET /api/huvela/ui/services/catalog`). */
export interface ServiceView {
  readonly key: string;
  /** A Linked Service starts on its owner's page; a Desk Service opens its form. */
  readonly kind: 'linked' | 'desk';
  readonly fulfilment: 'launch' | 'instant';
  readonly category: ServiceCategory;
  readonly labelKey: string;
  /** HR's label per data locale; wins over `labelKey` where present. */
  readonly labels: Readonly<Partial<Record<string, string>>>;
  readonly summaryKey: string;
  /** A Desk Service's summary per data locale (HR's words); empty for a Linked Service. */
  readonly summaries: Readonly<Partial<Record<string, string>>>;
  readonly href: string;
  readonly featured: boolean;
}

export interface CatalogView {
  readonly bulletins?: readonly BulletinView[];
  readonly linked: boolean;
  readonly featured: readonly ServiceView[];
  readonly categories: readonly { readonly category: ServiceCategory; readonly services: readonly ServiceView[] }[];
}

export interface BulletinView {
  readonly surface: 'catalog' | 'desk' | 'service';
  readonly key?: string;
  readonly kind: 'info' | 'disruption';
  readonly texts: ServiceView['labels'];
}

/** One row of My requests (`GET /api/huvela/ui/services/my-requests`). */
export interface MyRequestView {
  readonly key: string;
  readonly sourceId: string;
  readonly sourceLabelKey: string;
  readonly id: string;
  readonly reference: string | null;
  readonly kind: string | null;
  readonly title: ServiceText;
  readonly state: MyRequestState;
  readonly waitingForYou: boolean;
  readonly restricted: boolean;
  readonly to: string;
  readonly updatedAt: string;
}

export interface MyRequestsView {
  readonly linked: boolean;
  readonly scope: MyRequestScope;
  readonly items: readonly MyRequestView[];
  readonly next: string | null;
  readonly unavailable: readonly { readonly sourceId: string; readonly labelKey: string }[];
}
