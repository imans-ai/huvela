/**
 * Message Templates and their rendering: a closed list of kinds and channels, and merge fields
 * limited to the person's name, the Opening's public title, the Legal Entity and the recruiter's
 * name (none for an interview's time or place). A rejection has no field
 * for the reason or the note: a candidate who wants the reasons makes a data-subject request.
 * Rendering is plain text with `{{field}}` placeholders; an unknown field is refused when the
 * template is saved, never rendered.
 */

export const MESSAGE_KINDS = ['receipt', 'next_step', 'interview_invitation', 'rejection', 'offer', 'pool_invitation', 'privacy_notice', 'free'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** The channels a recruiter sends through outside Huvela; `huvela_mail` joins with the Host's mail seam. */
export const MESSAGE_CHANNELS = ['email_external', 'phone', 'messaging_external', 'in_person', 'letter'] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];

export const MESSAGE_STATES = ['draft', 'recorded_sent'] as const;
export type MessageState = (typeof MESSAGE_STATES)[number];

export const MESSAGE_LOCALES = ['pt-br', 'en', 'es', 'pt-pt'] as const;
export type MessageLocale = (typeof MESSAGE_LOCALES)[number];

export const MERGE_FIELDS = ['person_name', 'opening_title', 'legal_entity', 'recruiter_name'] as const;
export type MergeField = (typeof MERGE_FIELDS)[number];

export type MergeValues = Readonly<Record<MergeField, string>>;

export const MESSAGE_LIMITS = { subject: 200, body: 8000, name: 120 } as const;

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** The placeholders a text uses that are not merge fields; empty when every one is known. */
export function unknownFields(text: string): string[] {
  const unknown = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    const field = match[1]!;
    if (!(MERGE_FIELDS as readonly string[]).includes(field)) unknown.add(field);
  }
  return [...unknown];
}

/** The text with each placeholder replaced by its value. */
export function render(text: string, values: MergeValues): string {
  return text.replace(PLACEHOLDER, (whole, field: string) => ((MERGE_FIELDS as readonly string[]).includes(field) ? values[field as MergeField] : whole));
}

/**
 * Whether a closed Candidacy counts as "not informed": it was rejected, no rejection Message was
 * recorded as sent, and nobody marked it as one that cannot be informed.
 */
export function isNotInformed(input: { readonly outcome: string | null; readonly rejectionRecorded: boolean; readonly cannotBeInformed: boolean }): boolean {
  return input.outcome === 'rejected' && !input.rejectionRecorded && !input.cannotBeInformed;
}
