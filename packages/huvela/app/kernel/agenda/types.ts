/**
 * The pure part of the DP calendar screens: the response shapes of the routes under
 * `/api/huvela/ui/agenda/` (mirrored, never imported from the server), the words of items,
 * responsibility and timing, grouping by week and month, and the form schemas with the same shape as
 * the routes' inputs. No Nuxt or Vue runtime import, so Vitest covers it under `test/client/`.
 */
import { z } from 'zod';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export const TIMINGS = ['upcoming', 'due_soon', 'overdue', 'missed', 'closed'] as const;
export type Timing = (typeof TIMINGS)[number];

export const ITEM_KINDS = ['deadline', 'recurring_event', 'closing_period', 'task', 'milestone'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export type Completion = 'open' | 'done' | 'waived' | 'not_applicable';
export type ItemParams = Readonly<Record<string, string | number>>;

export type Holder
  = | { readonly kind: 'profile'; readonly profile: string }
    | { readonly kind: 'person'; readonly personId: string }
    | { readonly kind: 'external'; readonly name: string }
    | { readonly kind: 'nobody' };
export type HolderKind = Holder['kind'];
export const HOLDER_KINDS: readonly HolderKind[] = ['profile', 'person', 'external', 'nobody'];

export type MarkEvidence
  = | { readonly kind: 'document'; readonly documentId: string; readonly label: string }
    | { readonly kind: 'link'; readonly url: string; readonly label: string }
    | { readonly kind: 'note' };

export interface MarkView {
  readonly id: string;
  readonly family: string;
  readonly itemKey: string;
  readonly sourceCode: string;
  readonly completion: 'done' | 'waived';
  readonly evidence: MarkEvidence | null;
  readonly note: string | null;
  readonly markedBy: string;
  readonly markedAt: string;
  readonly dueOn: string;
  readonly removedAt: string | null;
  readonly version: number;
}

export interface ItemExplanation {
  readonly ruleKey: string;
  readonly params?: ItemParams;
  readonly citation?: string | null;
  readonly unconfirmed?: string | null;
  readonly shiftedFrom?: string | null;
}

export interface ItemEvidence {
  readonly kind: string;
  readonly ref: string;
  readonly label: string;
  readonly link: string | null;
}

export interface ResponsibleView {
  readonly token: string;
  readonly holder: Holder | null;
  readonly personName: string | null;
  readonly nobodyInHuvela: boolean;
}

/** `GET /api/huvela/ui/agenda/items`, one item. */
export interface AgendaItemView {
  readonly id: string;
  readonly key: string;
  readonly family: string;
  readonly familyLabelKey: string;
  readonly kind: ItemKind;
  readonly sourceCode: string;
  readonly authoritative: boolean;
  readonly restricted: boolean;
  readonly titleKey: string;
  readonly params: ItemParams;
  readonly legalEntityId: string;
  readonly legalEntityName: string;
  readonly establishmentId: string | null;
  readonly due: string;
  readonly week: string;
  readonly window: { readonly from: string; readonly to: string } | null;
  readonly explanation: ItemExplanation | null;
  readonly completion: Completion;
  readonly timing: Timing;
  readonly evidence: ItemEvidence | null;
  readonly mark: MarkView | null;
  readonly history: MarkView | null;
  readonly link: string | null;
  readonly count: number | null;
  readonly statutory: boolean;
  readonly responsible: ResponsibleView;
  readonly organizationItemId: string | null;
  readonly markable: boolean;
}

export interface SourceReport {
  readonly code: string;
  readonly area: string;
  readonly families: readonly string[];
  readonly authoritative: boolean;
  readonly status: 'answered' | 'not_covered' | 'failed' | 'superseded';
  readonly coveredUntil: string | null;
  readonly reasonKey: string | null;
  readonly params: ItemParams;
}

export interface AgendaFamily {
  readonly code: string;
  readonly labelKey: string;
}

/** `GET /api/huvela/ui/agenda/items`. */
export interface AgendaView {
  readonly from: string;
  readonly to: string;
  readonly items: readonly AgendaItemView[];
  readonly counts: Readonly<Record<Timing, number>>;
  readonly sources: readonly SourceReport[];
  readonly unassigned: readonly { readonly legalEntityId: string; readonly legalEntityName: string; readonly family: string; readonly familyLabelKey: string }[];
  readonly families: readonly AgendaFamily[];
  readonly legalEntities: readonly { readonly id: string; readonly name: string }[];
  readonly viewer: { readonly manage: boolean };
}

/** `GET /api/huvela/ui/agenda/responsibilities`, one row. */
export interface ResponsibilityRow {
  readonly family: string;
  readonly labelKey: string;
  readonly holder: Holder | null;
  readonly personName: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly next: { readonly holder: Holder; readonly personName: string | null; readonly from: string } | null;
  readonly version: number;
}

export interface ResponsibilitiesView {
  readonly legalEntityId: string;
  readonly on: string;
  readonly rows: readonly ResponsibilityRow[];
}

export type DayKind = 'labour' | 'banking';

export type ScheduleRule
  = | { readonly kind: 'relative'; readonly amount: number; readonly unit: 'calendar_days' | 'business_days'; readonly direction: 'after' | 'before'; readonly dayKind?: DayKind; readonly shift?: 'none' | 'earlier' | 'later' }
    | { readonly kind: 'day_of_month'; readonly day: number; readonly months: number; readonly dayKind: DayKind; readonly shift: 'none' | 'earlier' | 'later' }
    | { readonly kind: 'last_business_day'; readonly months: number; readonly dayKind: DayKind };

export type OrganizationSchedule
  = | { readonly kind: 'once'; readonly date: string }
    | { readonly kind: 'monthly'; readonly rule: ScheduleRule }
    | { readonly kind: 'yearly'; readonly month: number; readonly rule: ScheduleRule };

/** `GET /api/huvela/ui/agenda/organization-items`, one item. */
export interface OrganizationItemView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  readonly title: string;
  readonly family: string;
  readonly kind: ItemKind;
  readonly schedule: OrganizationSchedule;
  readonly responsible: Holder | null;
  readonly activeFrom: string;
  readonly activeTo: string | null;
  readonly note: string | null;
  readonly state: 'active' | 'removed';
  readonly version: number;
}

/** The Home card's data. */
export interface DueThisWeekData {
  readonly overdue: number;
  readonly dueSoon: number;
  readonly mine: number;
}

// ---------------------------------------------------------------------------------------------
// Words

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

/**
 * The badge of a timing: a label and an icon (the pattern), with a colour that never carries the
 * meaning alone. A closed item is green only when its owner says so; one closed by a mark in the
 * agenda (HR's word, without the owner's evidence) stays neutral, so handing the inputs to the
 * accountant never paints a filing as received.
 */
export function timingBadge(timing: Timing, closedBy: 'owner' | 'mark' = 'owner'): { readonly key: string; readonly color: BadgeColor; readonly icon: string } {
  switch (timing) {
    case 'overdue':
      return { key: 'overdue', color: 'error', icon: 'i-lucide-alarm-clock-off' };
    case 'missed':
      return { key: 'missed', color: 'error', icon: 'i-lucide-circle-x' };
    case 'due_soon':
      return { key: 'due_soon', color: 'warning', icon: 'i-lucide-clock' };
    case 'upcoming':
      return { key: 'upcoming', color: 'info', icon: 'i-lucide-calendar' };
    case 'closed':
      return closedBy === 'mark'
        ? { key: 'closed_marked', color: 'neutral', icon: 'i-lucide-check' }
        : { key: 'closed', color: 'success', icon: 'i-lucide-circle-check' };
  }
}

/** Whether an item's source is a reference that does not vouch for its completion (a pack's statutory calendar). */
export const isReference = (item: Pick<AgendaItemView, 'authoritative' | 'organizationItemId'>) => !item.authoritative && item.organizationItemId === null;

/** An item's title: "restricted item" for a restricted one, else its copy with its parameters. */
export function itemTitle(item: Pick<AgendaItemView, 'titleKey' | 'params' | 'count'>, t: Translate): string {
  return t(item.titleKey, { ...item.params, count: item.count ?? 0 });
}

/** The name of a profile key: a default profile's copy, else the key as written. */
const DEFAULT_PROFILES = ['employee', 'manager', 'hr_generalist', 'payroll_analyst', 'recruiter', 'health_professional', 'privacy_officer', 'administrator'];
export function profileLabel(key: string, t: Translate): string {
  return DEFAULT_PROFILES.includes(key) ? t(`huvela.access.profiles.defaults.${key}`) : key;
}

/** Who answers, in words: the profile's holders, the person, the external party, or nobody in Huvela. */
export function holderText(holder: Holder | null, personName: string | null, t: Translate): string {
  if (holder === null || holder.kind === 'nobody') return t('huvela.agenda.responsible.nobody');
  if (holder.kind === 'external') return t('huvela.agenda.responsible.external', { name: holder.name });
  if (holder.kind === 'person') return personName ?? t('huvela.agenda.responsible.person_unknown');
  return t('huvela.agenda.responsible.profile', { profile: profileLabel(holder.profile, t) });
}

/** A mark in words: done or waived, by whom is left to the history. */
export function markText(mark: MarkView, t: Translate): string {
  return mark.completion === 'done' ? t('huvela.agenda.marks.done_note', { note: mark.note ?? '' }) : t('huvela.agenda.marks.waived_note', { note: mark.note ?? '' });
}

/** A recurring rule in words, for the settings list. */
export function scheduleText(schedule: OrganizationSchedule, t: Translate, formatDate: (date: string) => string): string {
  if (schedule.kind === 'once') return t('huvela.agenda.schedules.once', { date: formatDate(schedule.date) });
  const rule = ruleText(schedule.rule, t);
  if (schedule.kind === 'monthly') return t('huvela.agenda.schedules.monthly', { rule });
  return t('huvela.agenda.schedules.yearly', { rule, month: t(`huvela.agenda.months.${schedule.month}`) });
}

function ruleText(rule: ScheduleRule, t: Translate): string {
  if (rule.kind === 'relative') return t(`huvela.agenda.rules_text.relative_${rule.unit}`, { count: rule.amount });
  if (rule.kind === 'day_of_month') return t('huvela.agenda.rules_text.day_of_month', { day: rule.day });
  return t('huvela.agenda.rules_text.last_business_day');
}

// ---------------------------------------------------------------------------------------------
// Grouping

/** The list grouped: the late items first, then one group per week, in order. */
export function listGroups(items: readonly AgendaItemView[]): { readonly key: string; readonly week: string | null; readonly items: readonly AgendaItemView[] }[] {
  const late = items.filter(item => item.timing === 'overdue' || item.timing === 'missed');
  const groups: { key: string; week: string | null; items: AgendaItemView[] }[] = [];
  if (late.length > 0) groups.push({ key: 'late', week: null, items: [...late] });
  for (const item of items) {
    if (item.timing === 'overdue' || item.timing === 'missed') continue;
    const last = groups[groups.length - 1];
    if (last && last.week === item.week) last.items.push(item);
    else groups.push({ key: item.week, week: item.week, items: [item] });
  }
  return groups;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM-DD` of a year, month (1–12) and day. */
export const isoDate = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;

/** The first and last day of a month (`YYYY-MM`). */
export function monthBounds(month: string): { from: string; to: string } {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return { from: isoDate(year, number, 1), to: isoDate(year, number, last) };
}

/** The month (`YYYY-MM`) `delta` months from another. */
export function shiftMonth(month: string, delta: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const date = new Date(Date.UTC(year, number - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`;
}

/**
 * The weeks of a month for the grid, Monday first: each day with its date (`null` outside the month)
 * and the items due on it.
 */
export function monthGrid(month: string, items: readonly AgendaItemView[]): { readonly date: string | null; readonly items: readonly AgendaItemView[] }[][] {
  const [year, number] = month.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const byDate = new Map<string, AgendaItemView[]>();
  for (const item of items) byDate.set(item.due, [...(byDate.get(item.due) ?? []), item]);
  const cells: { date: string | null; items: readonly AgendaItemView[] }[] = [];
  for (let blank = 0; blank < firstWeekday; blank += 1) cells.push({ date: null, items: [] });
  for (let day = 1; day <= days; day += 1) {
    const date = isoDate(year, number, day);
    cells.push({ date, items: byDate.get(date) ?? [] });
  }
  while (cells.length % 7 !== 0) cells.push({ date: null, items: [] });
  const weeks: { date: string | null; items: readonly AgendaItemView[] }[][] = [];
  for (let start = 0; start < cells.length; start += 7) weeks.push(cells.slice(start, start + 7));
  return weeks;
}

// ---------------------------------------------------------------------------------------------
// Forms

const reason = z.string().trim().max(2000);

/** The mark form: done with a note or a link, or waived with a reason. */
export const markFormSchema = z.object({
  completion: z.enum(['done', 'waived']),
  note: reason,
  linkUrl: z.string().trim().max(2000),
  linkLabel: z.string().trim().max(200),
}).superRefine((value, context) => {
  if (value.completion === 'waived' && value.note === '') context.addIssue({ code: 'custom', path: ['note'], message: 'huvela.agenda.errors.reason_required' });
  if (value.completion === 'done' && value.note === '' && value.linkUrl === '') context.addIssue({ code: 'custom', path: ['note'], message: 'huvela.agenda.errors.evidence_required' });
});

export interface MarkFormState {
  completion: 'done' | 'waived';
  note: string;
  linkUrl: string;
  linkLabel: string;
}

export const markFormState = (): MarkFormState => ({ completion: 'done', note: '', linkUrl: '', linkLabel: '' });

/** The body of `POST /api/huvela/ui/agenda/marks`. */
export function markFormInput(state: MarkFormState, item: Pick<AgendaItemView, 'legalEntityId' | 'family' | 'key' | 'due'>, linkFallback: string) {
  const url = state.linkUrl.trim();
  return {
    legalEntityId: item.legalEntityId,
    family: item.family,
    key: item.key,
    due: item.due,
    completion: state.completion,
    evidence: state.completion === 'done' && url !== '' ? { kind: 'link' as const, url, label: state.linkLabel.trim() || linkFallback } : null,
    note: state.note.trim() || null,
  };
}

/** The responsibility form. */
export const responsibilityFormSchema = z.object({
  kind: z.enum(['profile', 'person', 'external', 'nobody']),
  profile: z.string().trim().max(80),
  personId: z.string().max(36),
  external: z.string().trim().max(200),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().max(500),
}).superRefine((value, context) => {
  if (value.kind === 'profile' && value.profile === '') context.addIssue({ code: 'custom', path: ['profile'], message: 'huvela.agenda.errors.profile_required' });
  if (value.kind === 'person' && value.personId === '') context.addIssue({ code: 'custom', path: ['personId'], message: 'huvela.agenda.errors.person_required' });
  if (value.kind === 'external' && value.external === '') context.addIssue({ code: 'custom', path: ['external'], message: 'huvela.agenda.errors.external_name_required' });
});

export interface ResponsibilityFormState {
  kind: HolderKind;
  profile: string;
  personId: string;
  external: string;
  from: string;
  reason: string;
}

export function responsibilityFormState(row: ResponsibilityRow | null, today: string): ResponsibilityFormState {
  const holder = row?.holder ?? null;
  return {
    kind: holder?.kind ?? 'profile',
    profile: holder?.kind === 'profile' ? holder.profile : '',
    personId: holder?.kind === 'person' ? holder.personId : '',
    external: holder?.kind === 'external' ? holder.name : '',
    from: today,
    reason: '',
  };
}

function holderOf(state: { kind: HolderKind; profile: string; personId: string; external: string }): Holder {
  switch (state.kind) {
    case 'profile':
      return { kind: 'profile', profile: state.profile.trim() };
    case 'person':
      return { kind: 'person', personId: state.personId };
    case 'external':
      return { kind: 'external', name: state.external.trim() };
    case 'nobody':
      return { kind: 'nobody' };
  }
}

/** The body of `POST /api/huvela/ui/agenda/responsibilities`. */
export function responsibilityFormInput(state: ResponsibilityFormState, cell: { legalEntityId: string; family: string }) {
  return { legalEntityId: cell.legalEntityId, family: cell.family, from: state.from, holder: holderOf(state), reason: state.reason.trim() || null };
}

/** How an Organization item recurs in the form. */
export const SCHEDULE_KINDS = ['once', 'monthly', 'yearly'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];
/** The rule shapes the form offers. */
export const RULE_CHOICES = ['business_day', 'day_of_month', 'last_business_day'] as const;
export type RuleChoice = (typeof RULE_CHOICES)[number];

export const organizationItemFormSchema = z.object({
  title: z.string().trim().min(1).max(200),
  family: z.string().min(1).max(80),
  kind: z.enum(ITEM_KINDS),
  scheduleKind: z.enum(SCHEDULE_KINDS),
  date: z.string().max(10),
  month: z.number().int().min(1).max(12),
  ruleChoice: z.enum(RULE_CHOICES),
  day: z.number().int().min(1).max(31),
  dayKind: z.enum(['labour', 'banking']),
  responsibleKind: z.enum(['matrix', 'profile', 'person', 'external']),
  profile: z.string().trim().max(80),
  personId: z.string().max(36),
  external: z.string().trim().max(200),
  activeFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  activeTo: z.string().max(10),
  note: z.string().trim().max(2000),
}).superRefine((value, context) => {
  if (value.scheduleKind === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) context.addIssue({ code: 'custom', path: ['date'], message: 'huvela.agenda.errors.date_required' });
  if (value.responsibleKind === 'external' && value.external === '') context.addIssue({ code: 'custom', path: ['external'], message: 'huvela.agenda.errors.external_name_required' });
  if (value.responsibleKind === 'profile' && value.profile === '') context.addIssue({ code: 'custom', path: ['profile'], message: 'huvela.agenda.errors.profile_required' });
  if (value.responsibleKind === 'person' && value.personId === '') context.addIssue({ code: 'custom', path: ['personId'], message: 'huvela.agenda.errors.person_required' });
});

export interface OrganizationItemFormState {
  title: string;
  family: string;
  kind: ItemKind;
  scheduleKind: ScheduleKind;
  date: string;
  month: number;
  ruleChoice: RuleChoice;
  day: number;
  dayKind: DayKind;
  responsibleKind: 'matrix' | 'profile' | 'person' | 'external';
  profile: string;
  personId: string;
  external: string;
  activeFrom: string;
  activeTo: string;
  note: string;
}

function ruleChoiceOf(rule: ScheduleRule): { ruleChoice: RuleChoice; day: number; dayKind: DayKind } {
  if (rule.kind === 'relative') return { ruleChoice: 'business_day', day: rule.amount, dayKind: rule.dayKind ?? 'labour' };
  if (rule.kind === 'day_of_month') return { ruleChoice: 'day_of_month', day: rule.day, dayKind: rule.dayKind };
  return { ruleChoice: 'last_business_day', day: 1, dayKind: rule.dayKind };
}

export function organizationItemFormState(item: OrganizationItemView | null, today: string): OrganizationItemFormState {
  const schedule = item?.schedule ?? null;
  const rule = schedule && schedule.kind !== 'once' ? ruleChoiceOf(schedule.rule) : { ruleChoice: 'business_day' as const, day: 5, dayKind: 'labour' as const };
  const responsible = item?.responsible ?? null;
  return {
    title: item?.title ?? '',
    family: item?.family ?? 'organization',
    kind: item?.kind ?? 'task',
    scheduleKind: schedule?.kind ?? 'once',
    date: schedule?.kind === 'once' ? schedule.date : today,
    month: schedule?.kind === 'yearly' ? schedule.month : 1,
    ...rule,
    responsibleKind: responsible === null || responsible.kind === 'nobody' ? 'matrix' : responsible.kind,
    profile: responsible?.kind === 'profile' ? responsible.profile : '',
    personId: responsible?.kind === 'person' ? responsible.personId : '',
    external: responsible?.kind === 'external' ? responsible.name : '',
    activeFrom: item?.activeFrom ?? today,
    activeTo: item?.activeTo ?? '',
    note: item?.note ?? '',
  };
}

function scheduleRule(state: OrganizationItemFormState): ScheduleRule {
  if (state.ruleChoice === 'business_day') return { kind: 'relative', amount: state.day, unit: 'business_days', direction: 'after', dayKind: state.dayKind };
  if (state.ruleChoice === 'day_of_month') return { kind: 'day_of_month', day: state.day, months: 0, dayKind: state.dayKind, shift: 'earlier' };
  return { kind: 'last_business_day', months: 0, dayKind: state.dayKind };
}

/** The body of `POST /api/huvela/ui/agenda/organization-items`. */
export function organizationItemFormInput(state: OrganizationItemFormState, context: { id: string | null; legalEntityId: string }) {
  const schedule: OrganizationSchedule = state.scheduleKind === 'once'
    ? { kind: 'once', date: state.date }
    : state.scheduleKind === 'monthly'
      ? { kind: 'monthly', rule: scheduleRule(state) }
      : { kind: 'yearly', month: state.month, rule: scheduleRule(state) };
  return {
    id: context.id,
    legalEntityId: context.legalEntityId,
    title: state.title.trim(),
    family: state.family,
    kind: state.kind,
    schedule,
    responsible: state.responsibleKind === 'matrix' ? null : holderOf({ ...state, kind: state.responsibleKind }),
    activeFrom: state.activeFrom,
    activeTo: state.activeTo || null,
    note: state.note.trim() || null,
  };
}
