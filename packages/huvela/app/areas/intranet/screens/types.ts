/**
 * The shapes the device routes of the intranet answer (`/api/huvela/ui/intranet/kiosk/*` and
 * `/api/huvela/ui/intranet/screen`), mirrored for the client, which never imports `server/`.
 */

/** Why the kiosk's identification ceremony refused (the `devices` kernel's refusal). */
export interface KioskRefusal {
  readonly outcome: 'refused';
  readonly reason: string;
  /** Copy in the `devices` module's locale file. */
  readonly i18nKey: string;
  readonly attemptsLeft: number | null;
  readonly until: string | null;
  readonly fallback: readonly string[];
}

/** One announcement the identified worker still has to confirm. */
export interface KioskAnnouncement {
  readonly publicationId: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly issuer: string | null;
  readonly dueOn: string;
  readonly versionNumber: number;
  readonly locale: string;
  readonly fallback: boolean;
  readonly requestVersion: number;
  readonly shared: boolean;
  readonly policyLinked: boolean;
}

export type KioskConfirmationsView
  = | { readonly outcome: 'identified'; readonly items: readonly KioskAnnouncement[] }
    | KioskRefusal;

export type KioskConfirmResult
  = | { readonly state: 'confirmed'; readonly version: number }
    | (KioskRefusal & { readonly state: 'refused' });

/** What the worker presents with every call. */
export interface KioskWorkerInput {
  readonly code: string;
  readonly pin: string;
}

/** One announcement on a Notice Screen. */
export interface ScreenAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly bodyHtml: string;
  readonly issuer: string | null;
  readonly priority: 'normal' | 'important';
  readonly publishedOn: string;
  readonly versionNumber: number;
  readonly locale: string;
}

export interface ScreenFeedView {
  readonly screen: { readonly name: string; readonly locale: string; readonly rotationSeconds: number };
  readonly items: readonly ScreenAnnouncement[];
}
