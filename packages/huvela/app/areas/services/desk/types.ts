/**
 * What the Desk and Desk Service settings routes answer, mirrored for the screens (client code never
 * imports `server/`).
 */
import type { ServiceCategory } from '../offer/types';
import type { DeskOpener, FormItem, LocalizedText } from '../requests/types';

/** `GET /api/huvela/ui/services/desks`. */
export interface DeskView {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly profiles: readonly string[];
  readonly members: readonly { readonly personId: string; readonly name: string }[] | null;
  readonly leads: readonly { readonly personId: string; readonly name: string }[];
  readonly fallback: boolean;
  readonly version: number;
}

export interface ServiceTermsView {
  readonly kiosk?: boolean;
  readonly targets?: { readonly firstResponseDays: number | null; readonly resolutionDays: number | null };
  readonly form: readonly FormItem[];
  readonly dataClass: (typeof SERVICE_DATA_CLASSES)[number];
  readonly restricted: boolean;
  readonly openers: readonly DeskOpener[];
  readonly subjectSees: boolean;
  readonly managerSees: 'none' | 'status';
  readonly approval: 'none' | 'before_work';
  readonly stages: readonly ('worker' | 'former')[];
}

export const DESK_SERVICE_STATES = ['draft', 'published', 'retired'] as const;
export type DeskServiceState = (typeof DESK_SERVICE_STATES)[number];

/** `GET /api/huvela/ui/services/desk-services`. */
export interface DeskServiceView {
  readonly key: string;
  readonly state: DeskServiceState;
  readonly retirable: boolean;
  readonly labels: LocalizedText;
  readonly summaries: LocalizedText;
  readonly keywords: Readonly<Record<string, readonly string[]>>;
  readonly category: ServiceCategory;
  readonly deskKey: string | null;
  readonly order: number | null;
  readonly featured: boolean;
  readonly draft: ServiceTermsView | null;
  readonly current: { readonly number: number; readonly terms: ServiceTermsView } | null;
  readonly version: number;
}

export const SERVICE_DATA_CLASSES = ['employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'health_occupational', 'disciplinary'] as const;
export const DESK_OPENERS = ['self', 'agent_on_behalf', 'manager_on_behalf', 'manager_about', 'agent_only'] as const;
