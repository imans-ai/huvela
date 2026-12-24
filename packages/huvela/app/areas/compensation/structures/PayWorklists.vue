<script setup lang="ts">
/**
 * The worklists of the Compensation overview: people below their range minimum (where a Collective
 * Adjustment or a new range leaves someone) and people outside their range either way, computed on
 * read for today. Each row has the range, the Reference Pay at full-time equivalent, the Range
 * Position, what it takes to reach the minimum and, for a holder of `huvela.pay_reviews.manage`,
 * "Propose a pay change", which opens an Off-cycle Pay Change for the person. Only people whose pay
 * the viewer may see are listed; until pay is recorded the lists say so.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import OffCycleChangeForm from './OffCycleChangeForm.vue';
import { type OffCycleChangeView, type WorklistKind, type WorklistRow, formatMoney, percentOf } from './model';
import { useWorklist } from './queries';

const { t, locale } = useI18n();
const session = useImansSession();
const router = useRouter();
const canPropose = computed(() => session.can('huvela.pay_reviews.manage'));
const today = new Date().toISOString().slice(0, 10);

const kind = ref<WorklistKind>('below_minimum');
const tabs = computed(() => [
  { value: 'below_minimum', label: t('huvela.compensation.structures.worklists.below_minimum.title') },
  { value: 'outside_range', label: t('huvela.compensation.structures.worklists.outside_range.title') },
]);
const worklist = useWorklist(kind);

const money = (amount: string, row: WorklistRow) => formatMoney(amount, row.currency, locale.value);
const position = (row: WorklistRow) => {
  const value = percentOf(row.rangePosition);
  return value === null ? '—' : `${value}%`;
};
const side = (row: WorklistRow) => t(`huvela.compensation.structures.worklists.side.${row.side}`);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.structures.worklists.person') },
  { id: 'grade', header: t('huvela.compensation.structures.worklists.grade') },
  { id: 'range', header: t('huvela.compensation.structures.worklists.range') },
  { id: 'pay', header: t('huvela.compensation.structures.worklists.pay') },
  { id: 'position', header: t('huvela.compensation.structures.worklists.position') },
  { id: 'gap', header: t('huvela.compensation.structures.worklists.gap') },
  { id: 'actions', header: '' },
]);

const formOpen = ref(false);
const chosen = ref<WorklistRow | null>(null);

function propose(row: WorklistRow) {
  chosen.value = row;
  formOpen.value = true;
}

async function onSaved(change: OffCycleChangeView) {
  await router.push({ path: '/huvela/compensation/pay-changes', query: { change: change.id } });
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.compensation.structures.worklists.title')"
      :description="t('huvela.compensation.structures.worklists.description')"
      :level="2"
    />
    <UTabs
      v-model="kind"
      :items="tabs"
      :content="false"
      variant="link"
    />
    <HuvelaRegion
      :query="worklist"
      :empty="{ icon: 'i-lucide-circle-check', title: t(`huvela.compensation.structures.worklists.${kind}.empty.title`), description: t(`huvela.compensation.structures.worklists.${kind}.empty.description`) }"
    >
      <template #default="{ data }">
        <UAlert
          v-if="data.pay === 'unsupported'"
          icon="i-lucide-wallet"
          color="neutral"
          variant="subtle"
          :title="t('huvela.compensation.overview.pay_unsupported.title')"
          :description="t('huvela.compensation.overview.pay_unsupported.description')"
        />
        <HuvelaTable
          v-else
          :data="data.rows"
          :caption="t(`huvela.compensation.structures.worklists.${kind}.title`)"
        >
          <template #table>
            <UTable
              :data="[...data.rows]"
              :columns="columns"
              :caption="t(`huvela.compensation.structures.worklists.${kind}.title`)"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-col">
                  <NuxtLink
                    :to="`/huvela/people/${row.original.personId}`"
                    class="font-medium text-highlighted hover:underline"
                  >
                    {{ row.original.name }}
                  </NuxtLink>
                  <span
                    v-if="row.original.jobTitle"
                    class="text-xs text-muted"
                  >{{ row.original.jobTitle }}</span>
                </div>
              </template>
              <template #grade-cell="{ row }">
                <span>{{ row.original.grade.code }} · {{ row.original.grade.name }}</span>
              </template>
              <template #range-cell="{ row }">
                <span class="tabular-nums">{{ money(row.original.min, row.original) }} – {{ money(row.original.max, row.original) }}</span>
              </template>
              <template #pay-cell="{ row }">
                <span class="tabular-nums">{{ money(row.original.referencePay, row.original) }}</span>
              </template>
              <template #position-cell="{ row }">
                <div class="flex items-center gap-2">
                  <UIcon
                    :name="row.original.side === 'below' ? 'i-lucide-arrow-down' : 'i-lucide-arrow-up'"
                    class="size-4 shrink-0 text-warning"
                  />
                  <span class="tabular-nums">{{ position(row.original) }}</span>
                  <span class="text-xs text-muted">{{ side(row.original) }}</span>
                </div>
              </template>
              <template #gap-cell="{ row }">
                <span class="tabular-nums">{{ row.original.side === 'below' ? money(row.original.gapToMinimum, row.original) : '—' }}</span>
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="canPropose"
                  class="flex justify-end"
                >
                  <UButton
                    :label="t('huvela.compensation.structures.worklists.propose')"
                    :aria-label="t('huvela.compensation.structures.worklists.propose_named', { name: row.original.name })"
                    color="neutral"
                    variant="outline"
                    @click="propose(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex min-h-16 flex-col gap-1">
              <NuxtLink
                :to="`/huvela/people/${row.personId}`"
                class="font-medium text-highlighted"
              >
                {{ row.name }}
              </NuxtLink>
              <span class="text-sm text-muted">{{ row.grade.code }} · {{ row.grade.name }} · {{ money(row.min, row) }} – {{ money(row.max, row) }}</span>
              <span class="text-sm text-default tabular-nums">{{ t('huvela.compensation.structures.worklists.card_line', { pay: money(row.referencePay, row), position: position(row), side: side(row) }) }}</span>
              <UButton
                v-if="canPropose"
                class="self-start"
                :label="t('huvela.compensation.structures.worklists.propose')"
                :aria-label="t('huvela.compensation.structures.worklists.propose_named', { name: row.name })"
                color="neutral"
                variant="outline"
                @click="propose(row)"
              />
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <OffCycleChangeForm
      v-if="chosen"
      v-model:open="formOpen"
      :subject="{ relationshipId: chosen.relationshipId, legalEntityId: chosen.legalEntityId, name: chosen.name }"
      :today="today"
      @saved="onSaved"
    />
  </section>
</template>
