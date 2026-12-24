<script setup lang="ts">
/**
 * The body of `/huvela/people/batches`: the Movement Batches by state, newest first, beside the
 * preview of the one chosen (`?batch=` in the address). "New batch" opens the form; the people list
 * links here with its filters (`?new=1&worklist=…&f=…&persons=…`), so "change these people" starts
 * a batch from what the list shows.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import BatchForm from './BatchForm.vue';
import BatchPreview from './BatchPreview.vue';
import { useBatches } from './queries';
import { BATCH_STATES, type BatchFilter, type BatchState, type BatchSummary, STATE_COLORS } from './types';

const ALL = 'all';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const format = useTimeFormat();
const state = ref<BatchState | typeof ALL>(ALL);
const batches = useBatches(() => (state.value === ALL ? null : state.value));
const creating = ref(false);
const notice = ref<string | null>(null);

const queryValue = (key: string): string | null => {
  const value = route.query[key];
  return typeof value === 'string' && value !== '' ? value : null;
};
const selected = computed(() => queryValue('batch'));

/** The filter the people list sent, if any. */
const initialFilter = computed<BatchFilter | null>(() => {
  const worklist = queryValue('worklist');
  const persons = queryValue('persons');
  let filters: Record<string, string> = {};
  try {
    const parsed: unknown = JSON.parse(queryValue('f') ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) filters = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === 'string')) as Record<string, string>;
  }
  catch {
    filters = {};
  }
  if (!worklist && !persons && Object.keys(filters).length === 0) return null;
  return { worklist, filters, personIds: persons ? persons.split(',') : null };
});

watch(() => queryValue('new'), (value) => {
  if (value) creating.value = true;
}, { immediate: true });

function choose(id: string | null): void {
  router.replace({ query: id ? { batch: id } : {} });
}

async function onCreated(id: string, excluded: number) {
  notice.value = excluded > 0 ? t('huvela.people.movements_batches.list.excluded', { count: excluded }) : null;
  await batches.refresh();
  choose(id);
}

const stateItems = computed<{ value: BatchState | typeof ALL; label: string }[]>(() => [
  { value: ALL, label: t('huvela.people.movements_batches.list.all_states') },
  ...BATCH_STATES.map(value => ({ value, label: t(`huvela.people.movements_batches.states.${value}`) })),
]);
const columns = computed(() => [
  { accessorKey: 'type', header: t('huvela.people.movements_batches.list.columns.type') },
  { accessorKey: 'effectiveDate', header: t('huvela.people.movements_batches.list.columns.date') },
  { accessorKey: 'size', header: t('huvela.people.movements_batches.list.columns.size') },
  { accessorKey: 'state', header: t('huvela.people.movements_batches.list.columns.state') },
  { id: 'actions', header: '' },
]);
const empty = computed(() => ({
  icon: 'i-lucide-layers',
  title: t('huvela.people.movements_batches.list.empty.title'),
  description: t('huvela.people.movements_batches.list.empty.description'),
  actionLabel: t('huvela.people.movements_batches.list.new'),
}));
const typeOf = (row: BatchSummary) => t(`huvela.people.movements_batches.types.${row.type}`);
</script>

<template>
  <div class="flex flex-col gap-6 @5xl:flex-row">
    <div class="flex flex-col gap-4 @5xl:w-2/5">
      <div class="flex flex-wrap items-end gap-3">
        <USelect
          v-model="state"
          :items="stateItems"
          :aria-label="t('huvela.people.movements_batches.list.state_filter')"
        />
        <UButton
          :label="t('huvela.people.movements_batches.list.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="creating = true"
        />
      </div>
      <p
        v-if="notice"
        class="text-sm text-muted"
        role="status"
      >
        {{ notice }}
      </p>
      <HuvelaRegion
        :query="batches"
        :empty="empty"
        @empty-action="creating = true"
      >
        <template #default="{ data }">
          <p
            v-if="data.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.people.movements_batches.list.no_results') }}
          </p>
          <HuvelaTable
            v-else
            :data="data"
            :caption="t('huvela.people.nav.batches')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="columns"
                :caption="t('huvela.people.nav.batches')"
              >
                <template #type-cell="{ row }">
                  <div class="flex flex-col">
                    <span class="font-medium text-highlighted">{{ typeOf(row.original) }}</span>
                    <span class="text-sm text-muted">{{ t(`huvela.people.movements_batches.sources.${row.original.source}`) }}</span>
                  </div>
                </template>
                <template #effectiveDate-cell="{ row }">
                  {{ format.date(row.original.effectiveDate) }}
                </template>
                <template #size-cell="{ row }">
                  {{ t('huvela.people.movements_batches.list.people', { count: row.original.size }) }}
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    :label="t(`huvela.people.movements_batches.states.${row.original.state}`)"
                    :color="STATE_COLORS[row.original.state]"
                    variant="subtle"
                  />
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t('huvela.people.movements_batches.list.open')"
                      :aria-label="t('huvela.people.movements_batches.list.open_named', { type: typeOf(row.original), date: format.date(row.original.effectiveDate) })"
                      color="neutral"
                      variant="outline"
                      @click="choose(row.original.id)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <button
                type="button"
                class="flex min-h-16 w-full flex-col items-start gap-1 text-left"
                @click="choose(row.id)"
              >
                <span class="font-medium text-highlighted">{{ typeOf(row) }}</span>
                <span class="text-sm text-muted">{{ format.date(row.effectiveDate) }} · {{ t('huvela.people.movements_batches.list.people', { count: row.size }) }}</span>
                <UBadge
                  :label="t(`huvela.people.movements_batches.states.${row.state}`)"
                  :color="STATE_COLORS[row.state]"
                  variant="subtle"
                />
              </button>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <div class="flex-1">
      <BatchPreview
        v-if="selected"
        :key="selected"
        :batch-id="selected"
        @changed="batches.refresh()"
        @opened="choose"
      />
      <ImansEmptyState
        v-else
        icon="i-lucide-layers"
        :heading-level="2"
        :title="t('huvela.people.movements_batches.list.choose.title')"
        :description="t('huvela.people.movements_batches.list.choose.description')"
      />
    </div>
    <BatchForm
      v-model:open="creating"
      :initial-filter="initialFilter"
      @created="onCreated"
    />
  </div>
</template>
