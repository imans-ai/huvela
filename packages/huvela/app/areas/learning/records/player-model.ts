export interface PlayerQuestion {
  id: string;
  prompt: string;
  options: { id: string; label: string }[];
}

export type PlayerContent
  = | { kind: 'quiz'; passMark: number; attempts: number }
    | { kind: 'text'; text: string | null }
    | { kind: 'video' | 'link'; url: string | null }
    | { kind: 'document'; documentId: string | null };

export interface PlayerActivity {
  key: string;
  title: string;
  required: boolean;
  state: 'not_started' | 'opened' | 'completed' | 'passed' | 'failed' | 'retry';
  content: PlayerContent;
  attempt: { id: string; number: number; result: {
    correct: number;
    total: number;
    passed: boolean;
    feedback: { id: string; correct: boolean; text?: string }[];
  } | null; } | null;
}

export interface PlayerSummary {
  id: string;
  title: string;
  state: 'enrolled' | 'in_progress' | 'completed' | 'failed' | 'withdrawn' | 'cancelled' | 'no_show' | 'waitlisted';
}

export interface PlayerView extends PlayerSummary {
  version: number;
  activities: PlayerActivity[];
}
