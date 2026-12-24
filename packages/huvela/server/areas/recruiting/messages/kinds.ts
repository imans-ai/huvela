/** What the messages group declares: the subject kinds of a Message Template and of a Message. */
import { defineSubjectKind } from '../../../kernel/ids';

export const messageTemplateKind = defineSubjectKind('recruiting_message_template');
export const messageKind = defineSubjectKind('recruiting_message');
