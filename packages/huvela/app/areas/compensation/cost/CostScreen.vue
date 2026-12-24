<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, useHuvelaQuery } from '../../../kernel/screens';

interface Entity { id: string; legalName: string }
interface Cell { legalEntityId: string; keyId: string | null; groupName: string | null; month: string; component: string; currency: string | null; amount: string | null; fte: string | null; status: string; reason: string | null }
const { t, locale } = useI18n();
const k = 'huvela.compensation.cost';
const month = ref(new Date().toISOString().slice(0, 7));
const basis = ref<'contractual' | 'actual'>('contractual');
const groupBy = ref<'unit' | 'cost_centre' | 'organization'>('unit');
const entity = ref<string>();
const entities = useHuvelaQuery<Entity[]>('/api/huvela/ui/compensation/cost/entities', { isEmpty: rows => !rows.length });
const entityOptions = computed(() => [{ label: t(`${k}.all`), value: 'all' }, ...(entities.data ?? []).map(item => ({ label: item.legalName, value: item.id }))]);
const query = useHuvelaQuery<Cell[]>('/api/huvela/ui/compensation/cost', {
  query: () => {
    const from = `${month.value}-01`;
    const next = new Date(`${from}T00:00:00Z`);
    next.setUTCMonth(next.getUTCMonth() + 1, 0);
    return { from, to: Number.isNaN(next.getTime()) ? from : next.toISOString().slice(0, 10), basis: basis.value, groupBy: groupBy.value, legalEntityId: entity.value === 'all' ? undefined : entity.value };
  },
  isEmpty: rows => rows.length === 0,
});
const bases = computed(() => (['contractual', 'actual'] as const).map(value => ({ value, label: t(`${k}.${value}`) })));
const groups = computed(() => (['unit', 'cost_centre', 'organization'] as const).map(value => ({ value, label: t(`${k}.${value}`) })));
const columns = computed(() => ['month', 'group', 'component', 'value', 'status'].map(id => ({ id, header: t(`${k}.${id}`) })));
const label = (cell: Cell) => cell.groupName || t(`${k}.unavailable`);
const component = (cell: Cell) => {
  const key = `${k}.components.${cell.component}`;
  const translated = t(key);
  return translated === key ? cell.component : translated;
};
const value = (cell: Cell) => cell.amount === null || !cell.currency
  ? cell.fte ?? '—'
  : new Intl.NumberFormat(locale.value, { style: 'currency', currency: cell.currency }).format(Number(cell.amount));
const state = (cell: Cell) => t(`${k}.${cell.reason ? 'suppressed' : cell.status}`);
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-end gap-3">
      <UFormField :label="t(`${k}.month`)">
        <UInput
          v-model="month"
          type="month"
        />
      </UFormField>
      <UFormField :label="t(`${k}.entity`)">
        <USelect
          v-model="entity"
          :items="entityOptions"
          :placeholder="t(`${k}.all`)"
        />
      </UFormField>
      <UFormField :label="t(`${k}.basis`)">
        <USelect
          v-model="basis"
          :items="bases"
        />
      </UFormField>
      <UFormField :label="t(`${k}.group`)">
        <USelect
          v-model="groupBy"
          :items="groups"
        />
      </UFormField>
    </div>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-coins', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.compensation.nav.cost')"
        >
          <template #table>
            <UTable
              :data="data"
              :columns="columns"
            >
              <template #month-cell="{ row }">
                {{ row.original.month.slice(0, 7) }}
              </template>
              <template #group-cell="{ row }">
                {{ label(row.original) }}
              </template>
              <template #component-cell="{ row }">
                {{ component(row.original) }}
              </template>
              <template #value-cell="{ row }">
                {{ value(row.original) }}
              </template>
              <template #status-cell="{ row }">
                {{ state(row.original) }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <p class="font-medium">
              {{ component(row) }} · {{ value(row) }}
            </p>
            <p class="text-muted">
              {{ label(row) }} · {{ state(row) }}
            </p>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
  </div>
</template>
