import type { Id } from '../../../kernel/ids';
import type { QuestionnaireItem } from '../../../kernel/questionnaire';
import type { PublicationChecklist } from './ports';

export interface PostingRule {
  readonly criterionId: Id;
  readonly item: string;
  readonly accepted: readonly string[];
}

export interface PublishedRule extends PostingRule {
  readonly criterion: string;
}

export interface PostingContent {
  readonly title: string;
  readonly description: string;
  readonly locale: string;
  readonly noticeVersion: string;
  readonly location?: string;
  readonly requirements?: string;
  readonly benefits?: string;
  readonly arrangement?: string;
  readonly pay?: { readonly minimum: string; readonly maximum?: string; readonly currency: string; readonly period: 'hour' | 'month' | 'year' };
  readonly items?: readonly QuestionnaireItem[];
  readonly rules?: readonly PostingRule[];
}

export type Confirmations = Readonly<Record<string, readonly string[]>>;

export interface ChecklistReceipt {
  readonly pack: string;
  readonly release: string;
  readonly checklists: readonly PublicationChecklist[];
}
