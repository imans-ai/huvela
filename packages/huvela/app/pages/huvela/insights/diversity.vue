<script setup lang="ts">
import { HuvelaRegion, HuvelaTable, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.diversity' }],
  permission: 'huvela.insights.diversity_view',
});

const { t } = useI18n();
const key = 'huvela.insights.diversity';
const dimensions = ['race', 'gender_identity', 'sexual_orientation', 'disability'] as const;
type Dimension = (typeof dimensions)[number];
interface Cell { category: string | null; decision: 'shown' | 'hidden'; count: number | null; reason: string | null }
interface Release {
  outcome: 'released' | 'insufficient' | 'stands' | 'withheld';
  reason: string | null;
  standing: { period: string } | null;
  minimum: number;
  erased: boolean;
  cells: readonly Cell[];
}
const dimension = ref<Dimension>('race');
const period = ref('latest');
const releases = useHuvelaQuery<{ periods: string[]; release: Release | null }>('/api/huvela/ui/insights/diversity', {
  query: () => ({ dimension: dimension.value, ...(period.value === 'latest' ? {} : { period: period.value }) }),
});
const periodItems = computed(() => [
  { value: 'latest', label: t(`${key}.latest`) },
  ...(releases.data?.periods ?? []).map(value => ({ value, label: value })),
]);
const dimensionItems = computed(() => dimensions.map(value => ({ value, label: t(`${key}.dimensions.${value}`) })));
const columns = computed(() => [
  { accessorKey: 'category', header: t(`${key}.category`) },
  { accessorKey: 'count', header: t(`${key}.count`) },
]);

function categoryLabel(cell: Cell): string {
  const category = cell.category ?? 'total';
  if (['total', 'declined', 'not_asked'].includes(category)) return t(`${key}.${category}`);
  return t(`huvela.people.identity_protected.self.options.${dimension.value}.${category}`);
}

function cellLabel(cell: Cell): string {
  if (cell.decision === 'shown' && cell.count !== null) return String(cell.count);
  const reason = cell.reason === 'membership_change' || cell.reason === 'complementary' ? cell.reason : 'below_minimum';
  return t(`${key}.${reason}`);
}
</script>

<template>
  <ImansPage
    id="huvela-insights-diversity"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-chart-pie"
        :title="t('huvela.insights.nav.diversity')"
        :description="t(`${key}.intro`)"
      />
    </template>
    <div class="grid gap-4 @3xl:grid-cols-2">
      <UFormField :label="t(`${key}.period`)">
        <USelect
          v-model="period"
          :items="periodItems"
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${key}.dimension`)">
        <USelect
          v-model="dimension"
          :items="dimensionItems"
          class="w-full"
        />
      </UFormField>
    </div>
    <HuvelaRegion :query="releases">
      <template #default="{ data: { release } }">
        <ImansEmptyState
          v-if="!release || release.erased || release.outcome === 'withheld' || release.outcome === 'insufficient'"
          icon="i-lucide-shield"
          :heading-level="2"
          :title="t(`${key}.${!release ? 'not_published' : release.erased ? 'withdrawn' : release.outcome}`)"
        />
        <template v-else>
          <p v-if="release.standing">
            {{ t(`${key}.${release.reason === 'small_change' ? 'stands_small_change' : 'stands_unchanged'}`, { period: release.standing.period }) }}
          </p>
          <p class="text-sm text-muted">
            {{ t(`${key}.minimum`, { minimum: release.minimum }) }}
          </p>
          <HuvelaTable
            :data="release.cells"
            :caption="t('huvela.insights.nav.diversity')"
          >
            <template #table>
              <UTable
                :data="[...release.cells]"
                :columns="columns"
                :caption="t('huvela.insights.nav.diversity')"
              >
                <template #category-cell="{ row }">
                  {{ categoryLabel(row.original) }}
                </template>
                <template #count-cell="{ row }">
                  {{ cellLabel(row.original) }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <p>{{ categoryLabel(row) }}</p>
              <p class="text-sm text-muted">
                {{ cellLabel(row) }}
              </p>
            </template>
          </HuvelaTable>
        </template>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
