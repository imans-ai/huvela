<script setup lang="ts">
import { HuvelaRegion, HuvelaTable } from '../../kernel/screens';
import type { HealthQueue, QueueRow } from './queue';

const props = defineProps<{ queue: HealthQueue; icon: string; title: string; description: string }>();
const slots = defineSlots<{ action?(props: { row: QueueRow }): unknown }>();
const { t, locale } = useI18n();
const { list, query, view, views } = props.queue;
const key = 'huvela.occupational_health.worklist';
const options = computed(() => views.map(value => ({ value, label: t(`${key}.${value}`) })));
const columns = computed(() => ['name', 'detail', 'state', 'date', ...(slots.action ? ['action'] : [])].map(accessorKey => ({ accessorKey, header: t(`${key}.${accessorKey}`) })));
function display(row: NonNullable<typeof query.data>['items'][number]) {
  const group = view.value === 'restrictions' ? 'adaptation.restrictions' : view.value === 'to_conclude' ? 'mine.purpose' : 'worklist';
  const state = row.state === 'performed' ? t('huvela.occupational_health.mine.state.performed') : t(`${key}.${row.state}`);
  return { ...row, raw: row, name: row.name ?? t(`${key}.restricted`), state,
    date: row.date ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(row.date)) : '—',
    detail: t(`huvela.occupational_health.${group}.${row.type}`, { value: row.value ?? '' }) };
}
</script>

<template>
  <ImansToolbar v-model:search="list.q.value">
    <USelect
      v-if="options.length > 1"
      v-model="view"
      :items="options"
      :aria-label="t(`${key}.view`)"
      @update:model-value="list.page.value = 1"
    />
  </ImansToolbar>
  <HuvelaRegion
    :query="query"
    :empty="{ icon, title: t(`${key}.empty`), description }"
  >
    <template #default="{ data }">
      <ImansNoResults
        v-if="!data.items.length"
        @clear-filters="list.clear()"
      />
      <HuvelaTable
        v-else
        :data="data.items.map(display)"
        :caption="title"
      >
        <template #table>
          <UTable
            :data="data.items.map(display)"
            :columns="columns"
            :caption="title"
          >
            <template #action-cell="{ row }">
              <slot
                name="action"
                :row="row.original.raw"
              />
            </template>
          </UTable>
        </template>
        <template #card="{ row }">
          <p class="font-medium">
            {{ row.name }}
          </p>
          <p>{{ row.detail }}</p>
          <p>{{ row.state }} · {{ row.date }}</p>
          <slot
            name="action"
            :row="row.raw"
          />
        </template>
      </HuvelaTable>
    </template>
  </HuvelaRegion>
</template>
