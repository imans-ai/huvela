export const decisions = ['released', 'redacted', 'withheld'] as const;
export const reasons = ['identifies_author', 'identifies_other', 'abusive', 'off_topic'] as const;
export type Decision = (typeof decisions)[number];
export type Reason = (typeof reasons)[number];

export interface ReviewItem {
  readonly ref: string;
  readonly item: string;
  readonly original: string | null;
  readonly status: Decision | 'pending';
  readonly rendition: string | null;
  readonly reason: Reason | null;
  readonly themes: readonly string[];
  readonly tags: readonly string[];
  readonly risk: boolean;
  readonly forwarded: boolean;
  readonly version: number;
}

interface Question {
  readonly item: string;
  readonly label: Readonly<Record<string, string>>;
}

export interface Queue {
  readonly topics?: readonly { readonly value: string; readonly percent: number }[];
  readonly items: readonly ReviewItem[];
  readonly questions: readonly Question[];
  readonly withheld: number;
  readonly originalsExpired: boolean;
  readonly themeOptions: readonly string[];
}

export interface Published {
  readonly items: readonly { ref: string; item: string; text: string }[];
  readonly questions: readonly Question[];
  readonly withheld: number;
  readonly themes: readonly { theme: string; count: number }[];
}
