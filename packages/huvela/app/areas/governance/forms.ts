/**
 * The client side of the governance forms: zod schemas of the same shape as the routes' inputs, the
 * conversion of a form's state into a route's input, and the badge colours of the states. Pure: no
 * Nuxt or Vue runtime import.
 */
import { z } from 'zod';
import { DATA_CLASSES, type DutyStanding, REQUEST_CHANNELS, REQUEST_OUTCOMES, REQUEST_RIGHTS, type RequestStanding } from './types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = z.string().regex(DATE);
const blankToNull = (value: string): string | null => value.trim() || null;

export const requestSchema = z.object({
  personId: z.string().min(1),
  legalEntityId: z.string().min(1),
  otherLegalEntityIds: z.array(z.string()),
  right: z.enum(REQUEST_RIGHTS),
  channel: z.enum(REQUEST_CHANNELS),
  receivedOn: date,
  details: z.string().max(4000),
});
export type RequestState = z.infer<typeof requestSchema>;

export function requestInput(state: RequestState) {
  return {
    personId: state.personId,
    legalEntityId: state.legalEntityId,
    otherLegalEntityIds: state.otherLegalEntityIds.filter(id => id !== state.legalEntityId),
    right: state.right,
    channel: state.channel,
    receivedOn: state.receivedOn,
    details: blankToNull(state.details),
  };
}

export const closeSchema = z.object({
  outcome: z.enum(REQUEST_OUTCOMES),
  answer: z.string().trim().min(1).max(8000),
});
export type CloseState = z.infer<typeof closeSchema>;

export const consentSchema = z.object({
  personId: z.string().min(1),
  legalEntityId: z.string().min(1),
  purpose: z.string().min(1),
  acceptanceId: z.string().min(1),
});
export type ConsentState = z.infer<typeof consentSchema>;

export const incidentSchema = z.object({
  legalEntityIds: z.array(z.string()).min(1),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(8000),
  detectedAt: z.string().min(1),
  awareOn: date,
  dataClasses: z.array(z.enum(DATA_CLASSES)),
  subjectsAffected: z.string().regex(/^\d*$/),
});
export type IncidentState = z.infer<typeof incidentSchema>;

/** `detectedAt` comes from a local date-time field: it is sent as the instant it names in the browser's zone. */
export function incidentInput(state: IncidentState) {
  return {
    legalEntityIds: state.legalEntityIds,
    title: state.title.trim(),
    description: blankToNull(state.description),
    detectedAt: new Date(state.detectedAt).toISOString(),
    awareOn: state.awareOn,
    dataClasses: state.dataClasses,
    subjectsAffected: state.subjectsAffected === '' ? null : Number(state.subjectsAffected),
  };
}

export const assessSchema = z.object({
  relevantRisk: z.enum(['yes', 'no']),
  assessment: z.string().trim().min(1).max(8000),
});
export type AssessState = z.infer<typeof assessSchema>;

export const communicationSchema = z.object({
  to: z.enum(['authority', 'subjects']),
  on: date,
});
export type CommunicationState = z.infer<typeof communicationSchema>;

/** The Ethics channel's setting: where a person reports, and whether it is receiving referrals. */
export const ethicsChannelSchema = z.object({
  address: z.string().trim().min(1).max(500),
  receiving: z.boolean(),
});
export type EthicsChannelState = z.infer<typeof ethicsChannelSchema>;

export const holdSchema = z.object({
  personId: z.string(),
  legalEntityId: z.string(),
  activity: z.string(),
  reason: z.string().trim().min(1).max(2000),
});
export type HoldState = z.infer<typeof holdSchema>;

export function holdInput(state: HoldState) {
  return {
    scope: { personId: state.personId || null, legalEntityId: state.legalEntityId || null, activity: state.activity || null },
    reason: state.reason.trim(),
  };
}

export const overlaySchema = z.object({
  from: date,
  controller: z.string().max(300),
  privacyOfficer: z.string().max(300),
  recipients: z.string().max(4000),
  legalBasisNotes: z.string().max(2000),
  retentionMonths: z.string().regex(/^\d*$/),
  reason: z.string().max(2000),
});
export type OverlayState = z.infer<typeof overlaySchema>;

/** Recipients are typed one per line. */
export function overlayInput(state: OverlayState, target: { legalEntityId: string; activity: string }) {
  return {
    legalEntityId: target.legalEntityId,
    activity: target.activity,
    from: state.from,
    controller: blankToNull(state.controller),
    privacyOfficer: blankToNull(state.privacyOfficer),
    recipients: state.recipients.split('\n').map(line => line.trim()).filter(line => line !== ''),
    legalBasisNotes: blankToNull(state.legalBasisNotes),
    retentionMonths: state.retentionMonths === '' ? null : Number(state.retentionMonths),
    reason: blankToNull(state.reason),
  };
}

export const reasonSchema = z.object({ reason: z.string().max(2000) });
export type ReasonState = z.infer<typeof reasonSchema>;

type BadgeColor = 'error' | 'warning' | 'success' | 'info' | 'neutral';

export const STANDING_COLORS: Readonly<Record<RequestStanding, BadgeColor>> = {
  overdue: 'error',
  due_soon: 'warning',
  on_time: 'info',
  no_deadline: 'neutral',
  closed: 'neutral',
};

export const DUTY_COLORS: Readonly<Record<DutyStanding, BadgeColor>> = {
  overdue: 'error',
  due: 'warning',
  awaiting_assessment: 'info',
  done: 'success',
};

/** The label of a consent purpose: its copy key, or what the Organization typed in the locale (or any locale). */
export function purposeText(label: { key: string | null; labels: Readonly<Record<string, string>> }, t: (key: string) => string, locale: string): string {
  if (label.key) return t(label.key);
  return label.labels[locale] ?? Object.values(label.labels)[0] ?? '';
}
