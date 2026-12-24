/**
 * Operation group `messages` of the `recruiting` area, server side, re-exported by the area's entry
 * point.
 *
 * Commands: `saveMessageTemplate` (`huvela.recruiting.configure`; new text is a new immutable
 * version), `prepareMessage` (from a template version with its merge fields, or free text),
 * `recordMessageSent` (the recruiter sent it from their own channel), `markCannotBeInformed`.
 * Queries: `messageTemplates`, `messagesOf` (recruiters), `notInformed`.
 *
 * Until the Host offers a mail seam, Huvela sends nothing: a Message is recorded as sent by staff,
 * and says so. A rejected Candidacy with no recorded rejection Message is "not informed".
 *
 * Hidden: rendering and the closed merge fields (never the reason or the note), the recipient's
 * contacts, which Candidacies count as not informed.
 */
export { MERGE_FIELDS, MESSAGE_CHANNELS, MESSAGE_KINDS, MESSAGE_LOCALES, MESSAGE_STATES, isNotInformed, render, unknownFields } from './domain/render';
export type { MergeField, MessageChannel, MessageKind, MessageLocale, MessageState } from './domain/render';
export { messageTemplates, saveMessageTemplate, writeMessageTemplate } from './templates';
export type { MessageTemplateInput, MessageTemplateView } from './templates';
export { markCannotBeInformed, messagesOf, notInformed, prepareMessage, recordMessageSent, writeMessage, writeSent } from './messages';
export type { MessageView, NotInformedLine, NotInformedView, PrepareMessageInput, PreparedMessage } from './messages';
export { messageKind, messageTemplateKind } from './kinds';
