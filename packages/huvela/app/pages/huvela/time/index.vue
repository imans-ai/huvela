<script setup lang="ts">
/**
 * Time tracking (`/huvela/time`): the time administrator's first screen: per open or in-review
 * period, how many sheets are open, ready, blocked, reviewed and closed, and the Period Impacts
 * waiting; links to the sheets, exceptions, requests, closing, the hour bank and hand-offs.
 */
import { computed, ref } from 'vue';
import { PIPELINE, SheetTable, type SheetSummary, useClosingProgress } from '../../../areas/worktime';
import { HuvelaRegion } from '../../../kernel/screens';
import { SegmentedBar } from '../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking' }],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.worktime.closing.progress';
const selectedPeriod = ref<string>();
const filter = ref<{ place: string | null; state: string } | null>(null);
const progress = useClosingProgress(selectedPeriod);
const periodId = computed(() => progress.data?.period?.id);
const sheets = computed(() => {
  const active = filter.value;
  const listed = progress.data?.sheets ?? [];
  return active ? listed.filter(sheet => sheet.establishmentId === active.place && sheet.segment === active.state) : listed;
});
const periodItems = computed(() => (progress.data?.periods ?? []).map(period => ({ value: period.id, label: `${format.date(period.startsOn)} – ${format.date(period.endsOn)}` })));
const sheetLink = (sheet: SheetSummary) => `/huvela/time/sheets/${sheet.id}`;
const links = [
  { to: '/huvela/time/sheets', key: 'sheets', icon: 'i-lucide-file-text' },
  { to: '/huvela/time/exceptions', key: 'exceptions', icon: 'i-lucide-triangle-alert' },
  { to: '/huvela/time/requests', key: 'requests', icon: 'i-lucide-clipboard-list' },
  { to: '/huvela/time/closing', key: 'closing', icon: 'i-lucide-lock' },
  { to: '/huvela/time/hour-bank', key: 'hour_bank', icon: 'i-lucide-piggy-bank' },
  { to: '/huvela/time/handoffs', key: 'handoffs', icon: 'i-lucide-send' },
] as const;
const TONES = ['chart-1', 'chart-2', 'chart-3', 'chart-4', 'chart-5'] as const;
</script>

<template>
  <ImansPage
    id="huvela-time"
    width="full"
  >
    <div class="flex flex-col gap-6">
      <nav
        class="grid grid-cols-1 gap-3 @3xl:grid-cols-3"
        :aria-label="t(`${KEY}.links`)"
      >
        <ULink
          v-for="item in links"
          :key="item.key"
          :to="item.to"
          class="flex min-h-16 items-center gap-3 rounded-md border border-default p-4"
        >
          <UIcon
            :name="item.icon"
            class="size-5"
          />
          <span>{{ t(`${KEY}.go.${item.key}`) }}</span>
        </ULink>
      </nav>
      <HuvelaRegion
        :query="progress"
        :empty="{ icon: 'i-lucide-calendar-range', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
      >
        <template
          #default="{ data }"
        >
          <USelect
            :model-value="periodId"
            :items="periodItems"
            :aria-label="t('huvela.worktime.closing.sheets.period')"
            @update:model-value="selectedPeriod = $event; filter = null"
          />
          <ul
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="row in data.establishments"
              :key="row.establishmentId ?? 'unassigned'"
              class="flex flex-col gap-3 rounded-md border border-default p-4"
            >
              <ImansSectionHeader :title="row.name ?? t(`${KEY}.no_establishment`)" />
              <SegmentedBar
                :active="filter && filter.place === row.establishmentId ? filter.state : null"
                :label="row.name ?? t(`${KEY}.no_establishment`)"
                :segments="PIPELINE.map((key, index) => ({ key, label: t(`huvela.worktime.closing.states.${key}`), count: row.counts[key], tone: TONES[index] ?? 'chart-1' }))"
                @update:active="filter = $event === null ? null : { place: row.establishmentId, state: $event }"
              />
              <dl class="grid grid-cols-2 gap-2">
                <div>
                  <dt>{{ t(`${KEY}.acquisition_gaps`) }}</dt>
                  <dd>{{ row.acquisitionGaps }}</dd>
                </div>
                <div>
                  <dt class="text-sm text-muted">
                    {{ t(`${KEY}.impacts`) }}
                  </dt>
                  <dd class="font-heading text-lg">
                    {{ row.impacts }}
                  </dd>
                </div>
              </dl>
            </li>
          </ul>
          <SheetTable
            v-if="sheets.length"
            :sheets="sheets"
            :link="sheetLink"
          />
          <ImansEmptyState
            v-else
            icon="i-lucide-file-text"
            :title="t('huvela.worktime.closing.sheets.empty.title')"
            :description="t('huvela.worktime.closing.sheets.empty.description')"
          />
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
