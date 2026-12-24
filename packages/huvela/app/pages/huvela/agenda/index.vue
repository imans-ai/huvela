<script setup lang="ts">
/**
 * The DP calendar (`/huvela/agenda`; ADR 0033): every deadline, recurring event, closing period and
 * task of the personnel department that the reader may see, fed by every area. A list (overdue
 * first, then by week) over the next two months, or a month grid; filters by Legal Entity, family,
 * responsible and timing. It says when a source failed or does not cover the window, so "nothing
 * due" never hides "nobody answered", and warns of families nobody in Huvela answers for. Holders
 * of `huvela.agenda.manage` mark items of the statutory calendar and of the Organization done or
 * waived; items an area owns are completed in that area.
 */
import {
  AgendaList, AgendaMonth, type AgendaFilters, type AgendaItemView, MarkForm, TIMINGS, type Timing, monthBounds, shiftMonth, timingBadge, useAgenda,
  useRemoveMark,
} from '../../../kernel/agenda';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.agenda.nav.agenda' }],
  permission: 'huvela.agenda.view',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.agenda.manage'));

const ALL = 'all';
const today = new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

const firstQuery = (value: unknown) => (Array.isArray(value) ? value[0] : value);
const initialTiming = String(firstQuery(route.query.timing) ?? '');
const view = ref<'list' | 'month'>('list');
const month = ref(today.slice(0, 7));
const legalEntity = ref(ALL);
const family = ref(ALL);
const responsible = ref(String(firstQuery(route.query.responsible) ?? '') === 'me' ? 'me' : ALL);
const timing = ref<string>((TIMINGS as readonly string[]).includes(initialTiming) ? initialTiming : 'open');

const filters = computed((): AgendaFilters => {
  const window = view.value === 'month' ? monthBounds(month.value) : { from: addDays(today, -31), to: addDays(today, 62) };
  const timings: Timing[] = timing.value === ALL
    ? []
    : timing.value === 'open'
      ? ['upcoming', 'due_soon', 'overdue', 'missed']
      : [timing.value as Timing];
  return {
    ...window,
    legalEntityId: legalEntity.value === ALL ? null : legalEntity.value,
    family: family.value === ALL ? null : family.value,
    responsible: responsible.value === ALL ? null : responsible.value,
    timing: timings,
  };
});

const agenda = useAgenda(filters);
const monthLabel = computed(() => t('huvela.agenda.page.month.label', { month: t(`huvela.agenda.months.${Number(month.value.slice(5, 7))}`), year: month.value.slice(0, 4) }));

const viewItems = computed(() => [
  { value: 'list', label: t('huvela.agenda.page.views.list') },
  { value: 'month', label: t('huvela.agenda.page.views.month') },
]);
const legalEntityItems = computed(() => [
  { value: ALL, label: t('huvela.agenda.page.filters.all_entities') },
  ...(agenda.data?.legalEntities ?? []).map(entity => ({ value: entity.id, label: entity.name })),
]);
const familyItems = computed(() => [
  { value: ALL, label: t('huvela.agenda.page.filters.all_families') },
  ...(agenda.data?.families ?? []).map(entry => ({ value: entry.code, label: t(entry.labelKey) })),
]);
const responsibleItems = computed(() => [
  { value: ALL, label: t('huvela.agenda.page.filters.anyone') },
  { value: 'me', label: t('huvela.agenda.page.filters.mine') },
  { value: 'unassigned', label: t('huvela.agenda.page.filters.unassigned') },
  { value: 'external', label: t('huvela.agenda.page.filters.external') },
]);
const timingItems = computed(() => [
  { value: 'open', label: t('huvela.agenda.page.filters.open') },
  { value: ALL, label: t('huvela.agenda.page.filters.all_timings') },
  ...TIMINGS.map(value => ({ value, label: t(`huvela.agenda.timing.${value}`) })),
]);

const problems = computed(() => (agenda.data?.sources ?? []).filter(source => source.status === 'failed' || source.status === 'not_covered' || source.coveredUntil !== null));

const empty = computed(() => ({
  icon: 'i-lucide-calendar-check',
  title: t('huvela.agenda.page.empty.title'),
  description: t('huvela.agenda.page.empty.description'),
}));

const marking = ref<AgendaItemView | null>(null);
const markOpen = ref(false);
function openMark(item: AgendaItemView) {
  marking.value = item;
  markOpen.value = true;
}
const removeMark = useRemoveMark();
async function unmark(item: AgendaItemView) {
  if (item.mark && await removeMark.run(item.mark)) await agenda.refresh();
}

function openFromMonth(item: AgendaItemView) {
  if (item.link) {
    void navigateTo(item.link);
    return;
  }
  if (item.markable && !item.mark) openMark(item);
}
</script>

<template>
  <ImansPage
    id="huvela-agenda"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <div class="flex flex-wrap items-end gap-4">
            <UFormField
              name="view"
              :label="t('huvela.agenda.page.filters.view')"
            >
              <USelect
                v-model="view"
                :items="viewItems"
              />
            </UFormField>
            <UFormField
              v-if="legalEntityItems.length > 2"
              name="legalEntity"
              :label="t('huvela.agenda.page.filters.legal_entity')"
            >
              <USelect
                v-model="legalEntity"
                :items="legalEntityItems"
              />
            </UFormField>
            <UFormField
              name="family"
              :label="t('huvela.agenda.page.filters.family')"
            >
              <USelect
                v-model="family"
                :items="familyItems"
              />
            </UFormField>
            <UFormField
              name="responsible"
              :label="t('huvela.agenda.page.filters.responsible')"
            >
              <USelect
                v-model="responsible"
                :items="responsibleItems"
              />
            </UFormField>
            <UFormField
              name="timing"
              :label="t('huvela.agenda.page.filters.timing')"
            >
              <USelect
                v-model="timing"
                :items="timingItems"
              />
            </UFormField>
          </div>
        </template>
        <template #trailing>
          <UButton
            v-if="canManage"
            :label="t('huvela.agenda.page.settings')"
            to="/huvela/settings/agenda"
            icon="i-lucide-settings"
            color="neutral"
            variant="outline"
          />
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.agenda.page.intro') }}
    </p>
    <div
      v-if="view === 'month'"
      class="flex items-center gap-2"
    >
      <ImansIconButton
        icon="i-lucide-chevron-left"
        :label="t('huvela.agenda.page.month.previous')"
        @click="month = shiftMonth(month, -1)"
      />
      <span class="font-medium text-highlighted">{{ monthLabel }}</span>
      <ImansIconButton
        icon="i-lucide-chevron-right"
        :label="t('huvela.agenda.page.month.next')"
        @click="month = shiftMonth(month, 1)"
      />
    </div>
    <div
      v-if="problems.length > 0 || (agenda.data?.unassigned.length ?? 0) > 0"
      class="flex flex-col gap-2"
    >
      <UAlert
        v-for="source in problems"
        :key="source.code"
        :color="source.status === 'failed' ? 'error' : 'warning'"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t(`huvela.agenda.sources.status.${source.status === 'answered' ? 'partial' : source.status}`, { source: source.code })"
        :description="source.reasonKey ? t(source.reasonKey, { ...source.params, until: source.coveredUntil ? format.date(source.coveredUntil) : '' }) : undefined"
      />
      <UAlert
        v-for="cell in agenda.data?.unassigned ?? []"
        :key="`${cell.legalEntityId}:${cell.family}`"
        color="warning"
        variant="subtle"
        icon="i-lucide-user-x"
        :title="t('huvela.agenda.page.unassigned.title', { family: t(cell.familyLabelKey), entity: cell.legalEntityName })"
        :description="t('huvela.agenda.page.unassigned.description')"
      />
    </div>
    <HuvelaRegion
      :query="agenda"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap gap-2">
            <UBadge
              v-for="value in TIMINGS"
              :key="value"
              :label="t('huvela.agenda.page.count', { label: t(`huvela.agenda.timing.${value}`), count: data.counts[value] })"
              :color="timingBadge(value).color"
              :icon="timingBadge(value).icon"
              variant="subtle"
            />
          </div>
          <template v-if="data.items.length === 0">
            <ImansEmptyState
              icon="i-lucide-calendar-check"
              :heading-level="2"
              :title="t('huvela.agenda.page.no_results.title')"
              :description="t('huvela.agenda.page.no_results.description')"
            />
          </template>
          <AgendaList
            v-else-if="view === 'list'"
            :items="data.items"
            @mark="openMark"
            @unmark="unmark"
          />
          <AgendaMonth
            v-else
            :month="month"
            :items="data.items"
            @open="openFromMonth"
          />
        </div>
      </template>
    </HuvelaRegion>
    <MarkForm
      v-model:open="markOpen"
      :item="marking"
      @saved="agenda.refresh()"
    />
  </ImansPage>
</template>
