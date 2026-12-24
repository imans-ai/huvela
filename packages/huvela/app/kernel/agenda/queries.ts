/**
 * The agenda module's composables: the calendar for a window and filters, the Responsibility Matrix
 * of a Legal Entity, the Organization items, and the removals that ask first. Exported by the
 * module's client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n, useImansConfirm, useToast } from '#imports';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { AgendaView, MarkView, OrganizationItemView, ResponsibilitiesView, Timing } from './types';

const BASE = '/api/huvela/ui/agenda';

/** What the calendar is asked for. Empty lists and `null` mean "all". */
export interface AgendaFilters {
  readonly from: string;
  readonly to: string;
  readonly legalEntityId: string | null;
  readonly family: string | null;
  readonly responsible: string | null;
  readonly timing: readonly Timing[];
}

/** The DP calendar for a window; empty when nothing is due and every source answered. */
export function useAgenda(filters: MaybeRefOrGetter<AgendaFilters>): HuvelaQuery<AgendaView> {
  return useHuvelaQuery<AgendaView>(`${BASE}/items`, {
    query: () => {
      const value = toValue(filters);
      return {
        from: value.from,
        to: value.to,
        legalEntityIds: value.legalEntityId ?? undefined,
        families: value.family ?? undefined,
        responsible: value.responsible ?? undefined,
        timing: value.timing.length > 0 ? value.timing.join(',') : undefined,
      };
    },
  });
}

/** The Responsibility Matrix of a Legal Entity, today. */
export function useResponsibilities(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<ResponsibilitiesView> {
  return useHuvelaQuery<ResponsibilitiesView>(`${BASE}/responsibilities`, { query: () => ({ legalEntityId: toValue(legalEntityId) }) });
}

/** The Organization's own items at a Legal Entity. */
export function useOrganizationItems(legalEntityId: MaybeRefOrGetter<string>): HuvelaQuery<readonly OrganizationItemView[]> {
  return useHuvelaQuery<readonly OrganizationItemView[]>(`${BASE}/organization-items`, {
    query: () => ({ legalEntityId: toValue(legalEntityId) }),
    isEmpty: rows => rows.length === 0,
  });
}

/** Removes an Organization item after a yes/no confirmation; resolves `true` once it is done. */
export function useRemoveOrganizationItem() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<{ reason: string | null }, OrganizationItemView>('POST', () => `${BASE}/organization-items/${target.value}/remove`);

  async function run(item: { id: string; version: number; title: string }): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.agenda.settings.items.remove.title', { name: item.title }),
      description: t('huvela.agenda.settings.items.remove.description'),
      confirmLabel: t('huvela.agenda.settings.items.remove.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = item.id;
    const done = await command.run({ reason: null }, { expectedVersion: item.version });
    if (!done) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.agenda.settings.items.remove.done', { name: item.title }), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}

/** Removes a mark after a yes/no confirmation; the reason is the fixed "reopened from the calendar". */
export function useRemoveMark() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<{ reason: string }, MarkView>('POST', () => `${BASE}/marks/${target.value}/remove`);

  async function run(mark: { id: string; version: number }): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.agenda.marks.remove.title'),
      description: t('huvela.agenda.marks.remove.description'),
      confirmLabel: t('huvela.agenda.marks.remove.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = mark.id;
    const done = await command.run({ reason: t('huvela.agenda.marks.remove.reason') }, { expectedVersion: mark.version });
    if (!done) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.agenda.marks.remove.done'), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
