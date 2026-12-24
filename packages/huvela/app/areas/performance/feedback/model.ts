/**
 * Pure helpers of the Feedback screens: the parts of a text in the framework's order, the received
 * list split into what is new, what was read and what was put aside, the composer's text as it is
 * sent, and who a visibility shows the item to. No Vue or Nuxt import; tested under `test/client/`.
 */
import { FRAMEWORK_PARTS, type FeedbackFramework, type FeedbackItem, type FeedbackVisibility, type LocalizedText, PART_MAX, type RecipientView } from './types';

/** A text in a locale, else the default locale, else the first one written. */
export function textIn(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  return text[locale] ?? text['pt-br'] ?? Object.values(text)[0] ?? '';
}

/** The filled parts of a text, in the framework's order. */
export function partsOf(framework: FeedbackFramework, body: Readonly<Record<string, string>> | null): { part: string; text: string }[] {
  if (!body) return [];
  return FRAMEWORK_PARTS[framework].filter(part => (body[part] ?? '').trim().length > 0).map(part => ({ part, text: body[part]! }));
}

/** The received items: not opened yet, read, and archived, each newest first as the server sent them. */
export function splitReceived(items: readonly FeedbackItem[]): { unread: FeedbackItem[]; read: FeedbackItem[]; archived: FeedbackItem[] } {
  return {
    unread: items.filter(item => !item.archived && !item.opened && item.state === 'sent'),
    read: items.filter(item => !item.archived && (item.opened || item.state !== 'sent')),
    archived: items.filter(item => item.archived),
  };
}

/** The composer's parts as sent: only the framework's own, trimmed, empty ones left out. */
export function bodyToSend(framework: FeedbackFramework, draft: Readonly<Record<string, string>>): Record<string, string> {
  const body: Record<string, string> = {};
  for (const part of FRAMEWORK_PARTS[framework]) {
    const text = (draft[part] ?? '').trim();
    if (text.length > 0) body[part] = text;
  }
  return body;
}

/** The first problem of a draft, as a copy key suffix, or `null`: SBI needs the behaviour, the others some text. */
export function draftProblem(framework: FeedbackFramework, draft: Readonly<Record<string, string>>): 'body_required' | 'part_too_long' | null {
  const body = bodyToSend(framework, draft);
  if (Object.values(body).some(text => text.length > PART_MAX)) return 'part_too_long';
  if (framework === 'sbi' ? !body.behaviour : Object.keys(body).length === 0) return 'body_required';
  return null;
}

/**
 * Who the composer says will read the item: the recipient, and with `recipient_and_manager` the
 * manager today of the chosen relationship (or of the only one), or nobody else when there is none.
 */
export function audienceOf(recipient: RecipientView | null, visibility: FeedbackVisibility, relationshipId: string | null): { recipient: string | null; manager: string | null; needsRelationship: boolean } {
  if (!recipient) return { recipient: null, manager: null, needsRelationship: false };
  if (visibility === 'recipient') return { recipient: recipient.name, manager: null, needsRelationship: false };
  let chosen = recipient.relationships.length === 1 ? recipient.relationships[0] : undefined;
  if (relationshipId) chosen = recipient.relationships.find(entry => entry.relationshipId === relationshipId);
  return { recipient: recipient.name, manager: chosen?.manager?.name ?? null, needsRelationship: !chosen && recipient.relationshipRequired };
}
