<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { ChartFrame } from '../../../kernel/visual';
import { useAccess } from '../../../kernel/access';

interface Version { id: string; name: string; year: number; state: string; version: number; sourceVersionId: string | null }
interface Line { id: string; month: string; keyId: string; legalEntityId: string; groupName: string | null; plannedFte: string | null; kind: string }
interface Variance { month: string; keyId: string; legalEntityId: string; currency: string; budget: string | null; actual: string | null; contractual: string | null }
const props = defineProps<{ versionId?: string }>();
const { t } = useI18n();
const access = useAccess();
const k = 'huvela.compensation.cost';
const url = '/api/huvela/ui/compensation/budgets';
const versions = useHuvelaQuery<Version[]>(url, { isEmpty: rows => !rows.length });
const version = computed(() => versions.data?.find(row => row.id === props.versionId));
const plan = useHuvelaQuery<Line[]>(`${url}/plan`, { enabled: () => !!props.versionId, query: () => ({ versionId: props.versionId }), isEmpty: rows => !rows.length });
const variance = useHuvelaQuery<Variance[]>(`${url}/variance`, {
  enabled: () => version.value !== undefined,
  query: () => {
    const selected = version.value;
    return selected && { versionId: selected.id, from: `${selected.year}-01-01`, to: `${selected.year}-12-31` };
  },
  isEmpty: rows => !rows.length,
});
const columns = computed(() => ['month', 'group', 'kind', 'planned_fte'].map(id => ({ id, header: t(`${k}.${id}`) })));
const varianceColumns = computed(() => ['month', 'group', 'budget', 'contractual', 'actual'].map(id => ({ id, header: t(`${k}.${id}`) })));
const coordinate = (row: Pick<Line, 'legalEntityId' | 'keyId'>) => `${row.legalEntityId}/${row.keyId}`;
const chartKey = ref<string>();
const groups = computed(() => new Map((plan.data ?? []).map(row => [coordinate(row), row.groupName])));
const groupName = (row: Pick<Line, 'legalEntityId' | 'keyId'>) => groups.value.get(coordinate(row)) ?? t(`${k}.unavailable`);
const chartItems = computed(() => [...groups.value].map(([value, name]) => ({ value, label: name ?? t(`${k}.unavailable`) })));
const points = computed(() => {
  const months = new Map<string, number>();
  for (const row of plan.data ?? []) {
    if (coordinate(row) !== (chartKey.value ?? chartItems.value[0]?.value) || row.plannedFte === null) continue;
    const month = row.month.slice(0, 7);
    const sign = row.kind === 'reduction' ? -1 : 1;
    months.set(month, (months.get(month) ?? 0) + sign * Number(row.plannedFte));
  }
  return [...months].map(([month, fte]) => ({ month, fte }));
});
const edit = useHuvelaCommand<{ versionId: string; lineId: string; plannedFte: string }, { version: number }>('PATCH', `${url}/plan`);
const submit = useHuvelaCommand<{ versionId: string }, { version: number }>('POST', `${url}/submit`);
const selected = ref<Line>();
const fte = ref('');
function select(row: Line) {
  selected.value = row;
  fte.value = row.plannedFte ?? '';
}
async function save() {
  if (!selected.value || !version.value) return;
  if (await edit.run({ versionId: version.value.id, lineId: selected.value.id, plannedFte: fte.value }, { expectedVersion: version.value.version })) {
    selected.value = undefined;
    await Promise.all([versions.refresh(), plan.refresh(), ...(access.mayUse('huvela.people_cost.view') ? [variance.refresh()] : [])]);
  }
}
async function submitVersion() {
  if (!version.value) return;
  if (await submit.run({ versionId: version.value.id }, { expectedVersion: version.value.version })) await versions.refresh();
}
const canEdit = computed(() => version.value?.state === 'draft' && access.mayUse('huvela.people_budget_plan.manage'));
const showAmount = (amount: string | null, currency: string, missing: string) => amount === null ? t(`${k}.${missing}`) : `${amount} ${currency}`;
</script>

<template>
  <HuvelaRegion
    v-if="!versionId"
    :query="versions"
    :empty="{ icon: 'i-lucide-piggy-bank', title: t(`${k}.empty`) }"
  >
    <template #default="{ data }">
      <ul class="space-y-2">
        <li
          v-for="row in data"
          :key="row.id"
        >
          <UButton
            :to="`/huvela/compensation/budgets/${row.id}`"
            variant="soft"
            color="neutral"
          >
            {{ row.name }} · {{ row.year }} · {{ t(`${k}.${row.state}`) }}
          </UButton>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <div
    v-else
    class="space-y-6"
  >
    <div
      v-if="version"
      class="flex flex-wrap items-center gap-3"
    >
      <h2 class="font-semibold">
        {{ version.name }}
      </h2>
      <UBadge
        color="neutral"
        variant="subtle"
      >
        {{ t(`${k}.${version.state}`) }}
      </UBadge>
      <UButton
        v-if="version.state === 'draft' && access.mayUse('huvela.people_budget.manage')"
        :loading="submit.pending"
        @click="submitVersion"
      >
        {{ t(`${k}.budget_approval`) }}
      </UButton>
    </div>
    <UAlert
      v-if="submit.failure || edit.failure"
      color="error"
      :title="submit.message ?? edit.message ?? t(`${k}.invalid_state`)"
    />
    <HuvelaRegion
      :query="plan"
      :empty="{ icon: 'i-lucide-piggy-bank', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t(`${k}.planned_fte`)"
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
                {{ row.original.groupName ?? t(`${k}.unavailable`) }}
              </template>
              <template #kind-cell="{ row }">
                {{ t(`${k}.${row.original.kind}`) }}
              </template>
              <template #planned_fte-cell="{ row }">
                {{ row.original.plannedFte ?? '—' }}
                <UButton
                  v-if="canEdit"
                  variant="ghost"
                  @click="select(row.original)"
                >
                  {{ t(`${k}.edit`) }}
                </UButton>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <p>{{ row.groupName ?? t(`${k}.unavailable`) }} · {{ row.month.slice(0, 7) }} · {{ t(`${k}.${row.kind}`) }} · {{ row.plannedFte ?? '—' }}</p>
            <UButton
              v-if="canEdit"
              variant="ghost"
              @click="select(row)"
            >
              {{ t(`${k}.edit`) }}
            </UButton>
          </template>
        </HuvelaTable>
        <form
          v-if="selected"
          class="flex flex-wrap items-end gap-3"
          @submit.prevent="save"
        >
          <UFormField :label="t(`${k}.planned_fte`)">
            <UInput
              v-model="fte"
              inputmode="decimal"
            />
          </UFormField>
          <UButton
            type="submit"
            :loading="edit.pending"
          >
            {{ t(`${k}.save`) }}
          </UButton>
          <UButton
            variant="ghost"
            @click="selected = undefined"
          >
            {{ t(`${k}.cancel`) }}
          </UButton>
        </form>
        <UFormField :label="t(`${k}.group`)">
          <USelect
            v-model="chartKey"
            :items="chartItems"
            :placeholder="chartItems[0]?.label"
          />
        </UFormField>
        <ChartFrame
          type="bar"
          :data="points"
          index="month"
          :categories="[{ key: 'fte', label: t(`${k}.planned_fte`) }]"
          :label="t(`${k}.planned_fte`)"
          :info="{ measures: t(`${k}.stock_hint`), period: t(`${k}.month`), excludes: t(`${k}.missing_fte`) }"
          :table="{ caption: t(`${k}.planned_fte`), index: t(`${k}.month`) }"
          :state="points.length ? 'ready' : 'empty'"
        />
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-if="access.mayUse('huvela.people_cost.view')"
      :query="variance"
      :empty="{ icon: 'i-lucide-coins', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t(`${k}.budget`)"
        >
          <template #table>
            <UTable
              :data="data"
              :columns="varianceColumns"
            >
              <template #month-cell="{ row }">
                {{ row.original.month.slice(0, 7) }}
              </template>
              <template #group-cell="{ row }">
                {{ groupName(row.original) }}
              </template>
              <template #budget-cell="{ row }">
                {{ showAmount(row.original.budget, row.original.currency, 'not_budgeted') }}
              </template>
              <template #contractual-cell="{ row }">
                {{ showAmount(row.original.contractual, row.original.currency, 'unavailable') }}
              </template>
              <template #actual-cell="{ row }">
                {{ showAmount(row.original.actual, row.original.currency, 'unavailable') }}
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <p>{{ groupName(row) }} · {{ row.month.slice(0, 7) }} · {{ showAmount(row.budget, row.currency, 'not_budgeted') }}</p>
            <p>{{ t(`${k}.actual`) }}: {{ showAmount(row.actual, row.currency, 'unavailable') }}</p>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
  </div>
</template>
