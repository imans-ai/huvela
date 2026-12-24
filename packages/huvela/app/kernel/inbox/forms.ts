/**
 * The Inbox's response types (mirroring `GET /api/huvela/ui/inbox`, `/history`, `/count` and
 * `POST /seen`) and the words a screen shows for an item. Pure: no Nuxt, no Vue runtime.
 */
import type { AcceptanceRequestView } from '../documents';

export const INBOX_KINDS = ['approval', 'task', 'acceptance', 'work', 'acknowledgement'] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];

/** The kinds a registered source gives: an area's work, and what asks only to be seen. */
export type SourceKind = 'work' | 'acknowledgement';

export const DUE_STATES = ['overdue', 'dated', 'undated'] as const;
export type DueState = (typeof DUE_STATES)[number];

/** The Inbox's groups, in the order they are shown. */
export const URGENCIES = ['overdue', 'today', 'this_week', 'later'] as const;
export type Urgency = (typeof URGENCIES)[number];

/** What became of an item the viewer acted on. */
export const HISTORY_OUTCOMES = ['approved', 'returned', 'rejected', 'completed', 'accepted', 'seen', 'done'] as const;
export type HistoryOutcome = (typeof HISTORY_OUTCOMES)[number];

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** Values a copy key is filled with. */
export type InboxParams = Readonly<Record<string, string | number>>;

export interface InboxParty {
  readonly personId?: string;
  readonly role: 'requester' | 'subject';
  readonly name: string;
}

interface InboxItemBase {
  readonly id: string;
  readonly kind: InboxKind;
  /** The key of the source it came from; the renderer is picked by it. */
  readonly source: string;
  readonly sourceId: string;
  readonly title: string | null;
  readonly titleKey: string | null;
  readonly params: InboxParams | null;
  readonly documentType: string | null;
  readonly party: InboxParty | null;
  readonly onBehalfOf: string | null;
  readonly since: string | null;
  readonly dueOn: string | null;
  readonly due: DueState;
  /** Its group, read on the page's `today`. */
  readonly urgency: Urgency;
  /** Where the item is acted on; an acknowledgement may have none. */
  readonly link: string | null;
  readonly version: number;
}

export interface ApprovalDetail {
  readonly caseId: string;
  readonly requestType: string;
  readonly stageKey: string;
  readonly stageLabel: string | null;
  /** `sole_authority` asks for the requester's statement, so it is never approved in one tap. */
  readonly stepKind: 'approver' | 'fallback' | 'escalation' | 'sole_authority' | 'reassigned';
}

export interface TaskDetail {
  readonly listId: string;
  readonly templateName: string;
  readonly templateNameKey: string | null;
  readonly requirement: 'none' | 'confirmation' | 'document' | 'questionnaire' | 'acceptance';
}

export type InboxItem
  = | (InboxItemBase & { readonly kind: 'approval'; readonly link: string; readonly approval: ApprovalDetail })
    | (InboxItemBase & { readonly kind: 'task'; readonly link: string; readonly task: TaskDetail })
    | (InboxItemBase & { readonly kind: 'acceptance'; readonly link: string; readonly acceptance: AcceptanceRequestView })
    | (InboxItemBase & { readonly kind: SourceKind; readonly detail: Readonly<Record<string, unknown>> | null });

export interface InboxCounts {
  readonly total: number;
  readonly overdue: number;
  readonly approval: number;
  readonly task: number;
  readonly acceptance: number;
  readonly work: number;
  readonly acknowledgement: number;
}

export interface InboxPage {
  readonly items: readonly InboxItem[];
  readonly next: string | null;
  readonly counts: InboxCounts;
  /** The keys of the sources that failed; their items are missing from this page. */
  readonly unavailable: readonly string[];
  /** The day each item's urgency was read on. */
  readonly today: string;
}

/** One item the viewer already acted on (`GET /api/huvela/ui/inbox/history`). */
export interface InboxHistoryItem {
  readonly id: string;
  readonly kind: InboxKind;
  readonly source: string;
  readonly sourceId: string;
  readonly title: string | null;
  readonly titleKey: string | null;
  readonly params: InboxParams | null;
  readonly documentType: string | null;
  readonly party: InboxParty | null;
  readonly onBehalfOf: string | null;
  /** When the viewer acted, as an ISO instant. */
  readonly decidedAt: string;
  readonly outcome: HistoryOutcome;
  readonly link: string | null;
}

export interface InboxHistoryPage {
  readonly items: readonly InboxHistoryItem[];
  readonly next: string | null;
  readonly unavailable: readonly string[];
}

export type InboxBadge = Omit<InboxCounts, 'overdue'>;

/** What the Home card receives. */
export interface InboxCardData {
  readonly total: number;
  readonly overdue: number;
  readonly link: string;
  readonly items: readonly (Pick<InboxItemBase, 'id' | 'kind' | 'title' | 'titleKey' | 'params' | 'documentType' | 'dueOn' | 'due'> & { readonly link: string })[];
}

/** The icon of each kind. */
export const KIND_ICONS: Readonly<Record<InboxKind, string>> = {
  approval: 'i-lucide-stamp',
  task: 'i-lucide-list-checks',
  acceptance: 'i-lucide-signature',
  work: 'i-lucide-clipboard-list',
  acknowledgement: 'i-lucide-eye',
};

/**
 * What an item is, in words: its owner's copy key (filled with its parameters), else the text its
 * owner wrote, else (an Acceptance without a title) its Document type, else the kind.
 */
export function itemTitle(item: Pick<InboxItemBase, 'kind' | 'title' | 'titleKey' | 'documentType'> & { readonly params?: InboxParams | null }, t: Translate): string {
  if (item.titleKey) {
    const text = item.params ? t(item.titleKey, { ...item.params }) : t(item.titleKey);
    if (text !== item.titleKey) return text;
  }
  if (item.title) return item.title;
  if (item.documentType) {
    const key = `huvela.documents.types.${item.documentType}`;
    const text = t(key);
    return text === key ? item.documentType : text;
  }
  return t(`huvela.inbox.kinds.${item.kind}`);
}

/** The second line of a row: what kind of work it is and who it is about or from. */
export function itemContext(item: Pick<InboxItemBase, 'kind' | 'party'>, t: Translate): string {
  const kind = t(`huvela.inbox.kinds.${item.kind}`);
  if (!item.party) return kind;
  const party = t(`huvela.inbox.party.${item.party.role}`, { name: item.party.name });
  return `${kind} · ${party}`;
}

/** The action a row's button names. */
export function actionLabel(item: Pick<InboxItemBase, 'kind'>, t: Translate): string {
  return t(`huvela.inbox.actions.${item.kind}`);
}

/** The due state in words: `formatDate` writes a local date (`useTimeFormat().date`). */
export function dueText(item: Pick<InboxItemBase, 'due' | 'dueOn'>, t: Translate, formatDate: (date: string) => string): string {
  if (!item.dueOn) return t('huvela.inbox.due.none');
  const date = formatDate(item.dueOn);
  return item.due === 'overdue' ? t('huvela.inbox.due.overdue_since', { date }) : t('huvela.inbox.due.on', { date });
}

/** The badge colour of a due state. */
export function dueColor(due: DueState): 'error' | 'neutral' {
  return due === 'overdue' ? 'error' : 'neutral';
}

/** The icon of each group, next to its name (colour never says it alone). */
export const URGENCY_ICONS: Readonly<Record<Urgency, string>> = {
  overdue: 'i-lucide-alarm-clock',
  today: 'i-lucide-sun',
  this_week: 'i-lucide-calendar-range',
  later: 'i-lucide-calendar-clock',
};

/** The icon and colour of each outcome in the history, beside its name. */
export const OUTCOME_LOOK: Readonly<Record<HistoryOutcome, { readonly icon: string; readonly color: 'success' | 'error' | 'warning' | 'neutral' }>> = {
  approved: { icon: 'i-lucide-check', color: 'success' },
  returned: { icon: 'i-lucide-corner-up-left', color: 'warning' },
  rejected: { icon: 'i-lucide-x', color: 'error' },
  completed: { icon: 'i-lucide-check-check', color: 'success' },
  accepted: { icon: 'i-lucide-signature', color: 'success' },
  seen: { icon: 'i-lucide-eye', color: 'neutral' },
  done: { icon: 'i-lucide-check', color: 'neutral' },
};

/** The count a navigation badge shows: nothing at zero, `99+` above 99. */
export function badgeText(total: number): string | undefined {
  if (total <= 0) return undefined;
  return total > 99 ? '99+' : String(total);
}
