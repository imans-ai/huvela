/**
 * The words of the catalogue and of My requests, as pure functions: a Service's name (HR's label in
 * the reader's language, or the owner's copy), a row's title, the icon of a category and the
 * colour of a state (always beside its label).
 */
import type { MyRequestState, ServiceCategory, ServiceText, ServiceView } from './types';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** HR's label for the reader's locale when there is one, otherwise the owner's name. */
export function serviceName(service: Pick<ServiceView, 'labelKey' | 'labels'>, locale: string, t: Translate): string {
  const own = service.labels[locale]?.trim();
  return own ? own : t(service.labelKey);
}

/** HR's summary for the reader's locale when there is one (a Desk Service), otherwise the owner's line. */
export function serviceSummary(service: Pick<ServiceView, 'summaryKey' | 'summaries'>, locale: string, t: Translate): string {
  const own = service.summaries[locale]?.trim();
  return own ? own : t(service.summaryKey);
}

/** A record's own text, or its key translated with its parameters. */
export function textOf(text: ServiceText, t: Translate): string {
  if (typeof text === 'string') return text;
  return text.params ? t(text.key, { ...text.params }) : t(text.key);
}

const CATEGORY_ICONS: Readonly<Record<ServiceCategory, string>> = {
  my_data: 'i-lucide-user-round-pen',
  time_off: 'i-lucide-plane',
  pay: 'i-lucide-wallet',
  documents: 'i-lucide-file-text',
  equipment: 'i-lucide-laptop',
  learning: 'i-lucide-graduation-cap',
  health_safety: 'i-lucide-hard-hat',
  team: 'i-lucide-users',
  other: 'i-lucide-life-buoy',
};

export function categoryIcon(category: ServiceCategory): string {
  return CATEGORY_ICONS[category];
}

const STATE_COLORS: Readonly<Record<MyRequestState, 'warning' | 'info' | 'success' | 'neutral'>> = {
  waiting_for_you: 'warning',
  in_progress: 'info',
  done: 'success',
  cancelled: 'neutral',
};

export function stateColor(state: MyRequestState): 'warning' | 'info' | 'success' | 'neutral' {
  return STATE_COLORS[state];
}
