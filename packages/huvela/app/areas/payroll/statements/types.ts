/**
 * The shapes the statement screens read, mirroring the `statements` group's views (client code
 * imports no server code, not even types).
 */
import type { StatementKind } from '../results/types';

export type StatementState = 'ready' | 'published' | 'withheld' | 'superseded';
export type QuestionState = 'open' | 'answered' | 'closed';
export const QUESTION_STATES = ['open', 'answered', 'closed'] as const satisfies readonly QuestionState[];

export interface RunStatementRow {
  readonly id: string;
  readonly resultVersionId: string;
  readonly relationshipId: string;
  readonly personName: string;
  readonly kind: StatementKind;
  readonly state: StatementState;
  readonly withheldReason?: string | null;
  readonly publishedAt: string | null;
  readonly supersedeReason: string | null;
  readonly openQuestions: number;
  readonly version: number;
}

export interface PaymentEvidenceRow {
  readonly id: string;
  readonly paidOn: string;
  readonly scope: 'run' | 'person';
  readonly relationshipId: string | null;
  readonly documentId: string | null;
  readonly onBehalfOf: string | null;
  readonly recordedAt: string;
}

export interface RunStatementsView {
  readonly runId: string;
  readonly statements: readonly RunStatementRow[];
  readonly outsideAccess: number;
  readonly evidence: readonly PaymentEvidenceRow[];
}

export interface MyStatementItem {
  readonly id: string;
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly kind: StatementKind;
  readonly periodKey: string;
  readonly year: number;
  readonly state: 'published' | 'superseded';
  readonly publishedAt: string | null;
  readonly supersededBy: string | null;
  readonly supersedeReason: string | null;
  readonly questions: number;
}

export interface MyStatementsView {
  readonly linked: boolean;
  readonly relationships: readonly { readonly relationshipId: string; readonly legalEntityName: string }[];
  readonly statements: readonly MyStatementItem[];
}

export interface MyQuestion {
  readonly id: string;
  readonly text: string;
  readonly state: QuestionState;
  readonly answer: string | null;
  readonly askedAt: string;
  readonly answeredAt: string | null;
  readonly version: number;
}

export interface MyStatementDetail extends MyStatementItem {
  readonly thread: readonly MyQuestion[];
  readonly related: readonly { readonly id: string; readonly state: 'published' | 'superseded'; readonly publishedAt: string | null }[];
}

export interface QuestionRow {
  readonly id: string;
  readonly statementId: string;
  readonly runId: string;
  readonly relationshipId: string;
  readonly personName: string;
  readonly periodKey: string;
  readonly kind: StatementKind;
  readonly text: string;
  readonly answer: string | null;
  readonly state: QuestionState;
  readonly askedAt: string;
  readonly answeredAt: string | null;
  readonly version: number;
}
