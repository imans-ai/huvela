/**
 * What the devices routes answer, as the screens read them (mirrors `server/kernel/devices`; the
 * client never imports server code).
 */

/** What a Device is enrolled as. */
export const DEVICE_KINDS = ['kiosk', 'notice_screen'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** Where a worker's PIN stands. */
export const PIN_STATES = ['none', 'code_issued', 'code_expired', 'active'] as const;
export type PinState = (typeof PIN_STATES)[number];

/** A capability as a Device carries it. */
export interface DeviceCapabilityRow {
  readonly code: string;
  readonly labelKey: string;
  readonly identifiesWorker: boolean;
}

/** A registered Device Capability, for the enrolment form. */
export interface RegisteredCapability extends DeviceCapabilityRow {
  readonly kinds: readonly DeviceKind[];
}

export interface DeviceRow {
  readonly id: string;
  readonly name: string;
  readonly establishmentId: string;
  readonly establishmentName: string | null;
  readonly legalEntityId: string;
  readonly kind: DeviceKind;
  readonly capabilities: readonly DeviceCapabilityRow[];
  readonly state: 'active' | 'revoked';
  readonly credentialHint: string;
  readonly credentialIssuedAt: string;
  readonly rotations: number;
  readonly enrolledAt: string;
  readonly revokedAt: string | null;
  readonly revokedReason: string | null;
  readonly version: number;
}

/** What enrolment and rotation answer: the credential, shown this once. */
export interface IssuedCredential {
  readonly device: DeviceRow;
  readonly credential: string;
}

export interface PinStatusRow {
  readonly personId: string;
  readonly name: string | null;
  readonly state: PinState;
  readonly codeIssuedAt: string | null;
  readonly codeExpiresAt: string | null;
  readonly pinSetAt: string | null;
  readonly version: number;
}

/** The one-time code HR hands over in person, shown this once. */
export interface IssuedPinCode {
  readonly code: string;
  readonly expiresAt: string;
  readonly status: PinStatusRow;
}
