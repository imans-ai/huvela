<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.breadcrumbs.reports' }],
  permission: 'huvela.services.report',
});

const { t, n } = useI18n();
const key = 'huvela.services.reports';
const measures = ['volume', 'backlog', 'backlogAge', 'firstAnswer', 'timeToResolve', 'firstAnswerOnTime', 'resolutionOnTime', 'reopenRate', 'resolutionCodes', 'ratings'] as const;
const dimensions = ['service', 'category', 'desk', 'origin', 'legalEntity'] as const;
const measure = ref<(typeof measures)[number]>('volume');
const by = ref<(typeof dimensions)[number]>('desk');
const now = new Date();
const to = ref(now.toISOString().slice(0, 10));
const from = ref(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1)).toISOString().slice(0, 10));
const options = computed(() => measures.map(value => ({ value, label: t(`${key}.measures.${value}`) })));
const cuts = computed(() => dimensions.map(value => ({ value, label: t(`${key}.dimensions.${value}`) })));
const applied = ref({ measure: measure.value, by: by.value, from: from.value, to: to.value });
function apply() {
  applied.value = { measure: measure.value, by: by.value, from: from.value, to: to.value };
}

interface Row {
  readonly key: string;
  readonly label: string | null;
  readonly state: 'visible' | 'suppressed';
  readonly value: number | null;
  readonly p90?: number;
  readonly codes?: readonly { readonly code: string; readonly count: number }[];
}
const query = useHuvelaQuery<{ readonly rows: readonly Row[] }>(() => `/api/huvela/ui/services/reports?${new URLSearchParams(applied.value)}`, { isEmpty: data => data.rows.length === 0 });
const misses = useHuvelaQuery<readonly { readonly term: string; readonly count: number }[]>('/api/huvela/ui/services/search-misses', { isEmpty: data => data.length === 0 });
const percent = computed(() => ['firstAnswerOnTime', 'resolutionOnTime', 'reopenRate', 'ratings'].includes(applied.value.measure));
</script>

<template>
  <ImansPage
    id="huvela-services-reports"
    width="medium"
  >
    <div class="flex flex-col gap-6">
      <ImansSectionHeader
        :title="t(`${key}.title`)"
        :description="t(`${key}.intro`)"
      />
      <form
        class="grid grid-cols-1 gap-4 @3xl:grid-cols-2"
        @submit.prevent="apply"
      >
        <UFormField
          :label="t(`${key}.measure`)"
          name="measure"
        >
          <USelect
            v-model="measure"
            :items="options"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}.group`)"
          name="by"
        >
          <USelect
            v-model="by"
            :items="cuts"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}.from`)"
          name="from"
        >
          <UInput
            v-model="from"
            type="date"
            required
          />
        </UFormField>
        <UFormField
          :label="t(`${key}.to`)"
          name="to"
        >
          <UInput
            v-model="to"
            type="date"
            :min="from"
            required
          />
        </UFormField>
        <div>
          <UButton
            type="submit"
            :label="t(`${key}.apply`)"
          />
        </div>
      </form>
      <HuvelaRegion
        :query="query"
        :empty="{ title: t(`${key}.empty`), icon: 'i-lucide-chart-no-axes-column' }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="row in data.rows"
              :key="row.key"
              class="flex min-h-16 flex-wrap items-baseline justify-between gap-2 py-4"
            >
              <span>{{ row.label ?? t(`${key}.groups.${row.key}`, row.key) }}</span>
              <span
                v-if="row.state === 'suppressed'"
                class="text-muted"
              >{{ t(`${key}.suppressed`) }}</span>
              <ul v-else-if="row.codes">
                <li
                  v-for="entry in row.codes"
                  :key="entry.code"
                >
                  {{ t(`${key}.codes.${entry.code}`, entry.code) }}: {{ n(entry.count) }}
                </li>
              </ul>
              <span v-else-if="row.value !== null">
                {{ percent ? n(row.value, { style: 'percent', maximumFractionDigits: 1 }) : n(row.value, { maximumFractionDigits: 1 }) }}
                <span
                  v-if="row.p90 !== undefined"
                  class="text-muted"
                > · {{ t(`${key}.p90`, { value: n(row.p90) }) }}</span>
              </span>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
      <ImansSectionHeader
        :title="t(`${key}.misses.title`)"
        :description="t(`${key}.misses.intro`)"
      />
      <HuvelaRegion
        :query="misses"
        :empty="{ title: t(`${key}.misses.empty`), icon: 'i-lucide-search' }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="row in data"
              :key="row.term"
              class="flex min-h-16 items-center justify-between gap-2 py-4"
            >
              <span>{{ row.term }}</span>
              <span>{{ n(row.count) }}</span>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
