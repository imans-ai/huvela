<script setup lang="ts">
/**
 * Collective Adjustments and lapsed clause reviews (`/huvela/pay/adjustments`; ADR 0170). The
 * adjustments, newest effect first, with where each stands and how many rows are settled, left for
 * review, excluded or about leavers; "Plan an adjustment" picks an approved readjustment clause and
 * a Legal Entity and opens the new plan. Below, the typed clauses of agreements that ended with no
 * successor, each waiting for HR's decision per Legal Entity.
 *
 * Phone: both lists become one block per record (`HuvelaTable`), actions at the default size.
 */
import {
  type AdjustmentSummary, type LapsedClause, LapsedClauseForm, PlanAdjustmentForm, stateColor, useCollectiveAdjustments, useLapsedClauses,
} from '../../../../areas/pay';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.adjustments' }],
  permission: 'huvela.pay.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const adjustments = useCollectiveAdjustments();
const lapsed = useLapsedClauses();
const planOpen = ref(false);
const deciding = ref<LapsedClause | null>(null);
const decideOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'title', header: t('huvela.pay.adjustments.list.title') },
  { accessorKey: 'effectDate', header: t('huvela.pay.adjustments.list.effect_date') },
  { accessorKey: 'state', header: t('huvela.pay.adjustments.list.state') },
  { accessorKey: 'counts', header: t('huvela.pay.adjustments.list.rows') },
  { id: 'actions', header: blankTableHeader },
]);

const lapsedColumns = computed(() => [
  { id: 'clause', header: t('huvela.pay.adjustments.lapsed.clause') },
  { accessorKey: 'legalEntityName', header: t('huvela.pay.adjustments.lapsed.legal_entity') },
  { accessorKey: 'lapsedOn', header: t('huvela.pay.adjustments.lapsed.lapsed_on') },
  { accessorKey: 'decision', header: t('huvela.pay.adjustments.lapsed.decision') },
  { id: 'actions', header: blankTableHeader },
]);

const counts = (row: AdjustmentSummary) => t('huvela.pay.adjustments.list.counts', {
  resolved: row.counts.resolved,
  review: row.counts.needsReview,
  excluded: row.counts.excluded,
});

function decisionText(row: LapsedClause): string {
  const decision = row.decision;
  if (!decision) return t('huvela.pay.adjustments.lapsed.waiting');
  const label = t(`huvela.pay.adjustments.lapsed.decisions.${decision.decision}`);
  if (decision.from) return t('huvela.pay.adjustments.lapsed.decided_from', { decision: label, date: format.date(decision.from) });
  if (decision.reviewOn) return t('huvela.pay.adjustments.lapsed.decided_review', { decision: label, date: format.date(decision.reviewOn) });
  return label;
}

function decide(row: LapsedClause) {
  deciding.value = row;
  decideOpen.value = true;
}

async function planned(id: string) {
  await navigateTo(`/huvela/pay/adjustments/${id}`);
}

const empty = computed(() => ({ icon: 'i-lucide-trending-up', title: t('huvela.pay.adjustments.list.empty_title'), description: t('huvela.pay.adjustments.list.empty_description') }));
const lapsedEmpty = computed(() => ({ icon: 'i-lucide-calendar-x', title: t('huvela.pay.adjustments.lapsed.empty_title'), description: t('huvela.pay.adjustments.lapsed.empty_description') }));
</script>

<template>
  <ImansPage
    id="huvela-pay-adjustments"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-trending-up"
        :title="t('huvela.pay.nav.adjustments')"
        :description="t('huvela.pay.adjustments.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.pay.adjustments.plan.open')"
            icon="i-lucide-plus"
            color="primary"
            @click="planOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-8">
      <HuvelaRegion
        :query="adjustments"
        :empty="empty"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.pay.nav.adjustments')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="columns"
                :caption="t('huvela.pay.nav.adjustments')"
              >
                <template #title-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.title }}</span>
                  <span class="block text-sm text-muted">{{ row.original.legalEntityName }}</span>
                </template>
                <template #effectDate-cell="{ row }">
                  <span>{{ format.date(row.original.effectDate) }}</span>
                  <span
                    v-if="row.original.retroactive"
                    class="block text-sm text-muted"
                  >{{ t('huvela.pay.adjustments.list.retroactive') }}</span>
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    :label="t(`huvela.pay.adjustments.states.${row.original.state}`)"
                    :color="stateColor(row.original.state)"
                    variant="subtle"
                  />
                </template>
                <template #counts-cell="{ row }">
                  {{ counts(row.original) }}
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t('huvela.pay.adjustments.list.open')"
                      :aria-label="t('huvela.pay.adjustments.list.open_named', { name: row.original.title })"
                      :to="`/huvela/pay/adjustments/${row.original.id}`"
                      color="neutral"
                      variant="outline"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ row.title }}</span>
                <span class="text-sm text-muted">{{ row.legalEntityName }} · {{ format.date(row.effectDate) }}</span>
                <UBadge
                  class="self-start"
                  :label="t(`huvela.pay.adjustments.states.${row.state}`)"
                  :color="stateColor(row.state)"
                  variant="subtle"
                />
                <span class="text-sm">{{ counts(row) }}</span>
                <UButton
                  class="self-start"
                  :label="t('huvela.pay.adjustments.list.open')"
                  :aria-label="t('huvela.pay.adjustments.list.open_named', { name: row.title })"
                  :to="`/huvela/pay/adjustments/${row.id}`"
                  color="neutral"
                  variant="outline"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>

      <section class="flex flex-col gap-4">
        <ImansSectionHeader
          :title="t('huvela.pay.adjustments.lapsed.title')"
          :description="t('huvela.pay.adjustments.lapsed.description')"
        />
        <HuvelaRegion
          :query="lapsed"
          :empty="lapsedEmpty"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data"
              :caption="t('huvela.pay.adjustments.lapsed.title')"
            >
              <template #table>
                <UTable
                  :data="[...data]"
                  :columns="lapsedColumns"
                  :caption="t('huvela.pay.adjustments.lapsed.title')"
                >
                  <template #clause-cell="{ row }">
                    <span class="font-medium text-highlighted">{{ row.original.agreementTitle }} — {{ row.original.clauseNumber }}</span>
                    <span class="block text-sm text-muted">{{ t(row.original.parameterLabelKey) }}</span>
                  </template>
                  <template #lapsedOn-cell="{ row }">
                    {{ format.date(row.original.lapsedOn) }}
                  </template>
                  <template #decision-cell="{ row }">
                    {{ decisionText(row.original) }}
                  </template>
                  <template #actions-cell="{ row }">
                    <div class="flex justify-end">
                      <UButton
                        :label="row.original.decision ? t('huvela.pay.adjustments.lapsed.change') : t('huvela.pay.adjustments.lapsed.decide')"
                        :aria-label="t('huvela.pay.adjustments.lapsed.decide_named', { name: `${row.original.clauseNumber} · ${row.original.legalEntityName}` })"
                        color="neutral"
                        variant="outline"
                        @click="decide(row.original)"
                      />
                    </div>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-2">
                  <span class="font-medium text-highlighted">{{ row.agreementTitle }} — {{ row.clauseNumber }}</span>
                  <span class="text-sm text-muted">{{ row.legalEntityName }} · {{ format.date(row.lapsedOn) }}</span>
                  <span class="text-sm">{{ decisionText(row) }}</span>
                  <UButton
                    class="self-start"
                    :label="row.decision ? t('huvela.pay.adjustments.lapsed.change') : t('huvela.pay.adjustments.lapsed.decide')"
                    :aria-label="t('huvela.pay.adjustments.lapsed.decide_named', { name: `${row.clauseNumber} · ${row.legalEntityName}` })"
                    color="neutral"
                    variant="outline"
                    @click="decide(row)"
                  />
                </div>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <PlanAdjustmentForm
      v-model:open="planOpen"
      @planned="planned"
    />
    <LapsedClauseForm
      v-model:open="decideOpen"
      :clause="deciding"
      @saved="lapsed.refresh()"
    />
  </ImansPage>
</template>
