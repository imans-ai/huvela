<script setup lang="ts">
/**
 * Personnel administration → Collective Agreements → applicability by Establishment (ADR 0005,
 * item 7), as a grid: Establishments as rows, agreements as columns, and in each cell the
 * Applicability Decision that holds there, with its icon and label (applies, does not apply,
 * uncertain, conflict, waiting for a person, not proposed, outside the scope), never a blank.
 *
 * - A cell opens the decision with its basis (a popover; on a phone, a slideover from the grid's
 *   list), and "Decide" opens the decision form filled in. Opening a cell never records anything:
 *   the form's command validates, versions and audits.
 * - What the Country Pack proposed can also be confirmed all at once for an Establishment.
 * - The grid is its own twin: an HTML table walked with the arrow keys; below `@3xl` it becomes a
 *   list per Establishment. People's own decisions follow, per Establishment.
 * - Only a confirmed "applies" feeds the rules.
 */
import { useEventListener } from '@vueuse/core';
import {
  type ApplicabilityCell, type DecisionView, type EstablishmentApplicability, APPLICABILITY_CELL_ICONS, APPLICABILITY_CELL_STATES, ApplicabilityBasis, DecisionForm,
  applicabilityGrid, cellHash, decisionColor, decisionLabelKey, gridCell, parseCellHash, useApplicability, useConfirmApplicability, waitingDecisions,
} from '../../../../kernel/rules';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { type HeatGridCell, type HeatGridState, HeatGrid, defineBins } from '../../../../kernel/visual';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.agreements.nav.agreements', to: '/huvela/administration/agreements' },
    { labelKey: 'huvela.agreements.applicability.title' },
  ],
  permission: 'huvela.agreements.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const toast = useToast();
const canConfirm = computed(() => session.can('huvela.agreements.confirm'));
const overview = useApplicability();
const bulk = useConfirmApplicability();

const grid = computed(() => (overview.data ? applicabilityGrid(overview.data) : null));
const rows = computed(() => (grid.value?.rows ?? []).map(row => ({ key: row.key, label: `${row.legalEntityName} · ${row.name}` })));
const columns = computed(() => (grid.value?.columns ?? []).map(column => ({ key: column.key, label: column.title })));
const cells = computed<HeatGridCell[]>(() => (grid.value?.cells ?? []).map(cell => ({ row: cell.row, column: cell.column, state: cell.state, href: cellHash(cell) })));
const states = computed<Record<string, HeatGridState>>(() => Object.fromEntries(APPLICABILITY_CELL_STATES.map(state => [
  state,
  { label: t(`huvela.agreements.grid.states.${state}`), icon: APPLICABILITY_CELL_ICONS[state] },
])));
/** The grid draws states only; the bins are never used. */
const BINS = defineBins([1]);

const cellOf = (row: string, column: string) => (grid.value ? gridCell(grid.value, row, column) : null);
const rowLabel = (key: string) => rows.value.find(row => row.key === key)?.label ?? '';
const columnLabel = (key: string) => columns.value.find(column => column.key === key)?.label ?? '';

const deciding = ref<DecisionView | null>(null);
const decidingTitle = ref('');
const decideOpen = ref(false);

function decide(decision: DecisionView, title: string) {
  deciding.value = decision;
  decidingTitle.value = title;
  decideOpen.value = true;
}

// On a phone the grid is a list whose cells are links to `#decision:<row>:<column>`; the hash
// opens the cell in a slideover, and closing it clears the hash.
const opened = ref<{ row: string; column: string } | null>(null);
const openedCell = computed<ApplicabilityCell | null>(() => (opened.value ? cellOf(opened.value.row, opened.value.column) : null));
const sync = (hash: string) => {
  opened.value = parseCellHash(hash);
};
watch(() => route.hash, sync, { immediate: true });
useEventListener(import.meta.client ? window : null, 'hashchange', () => sync(window.location.hash));

const sheetOpen = computed({
  get: () => openedCell.value !== null,
  set: (open: boolean) => {
    if (open) return;
    opened.value = null;
    if (route.hash) void router.replace({ query: route.query, hash: '' });
  },
});

function decideCell(cell: ApplicabilityCell) {
  if (!cell.decision) return;
  sheetOpen.value = false;
  decide(cell.decision, `${rowLabel(cell.row)} · ${columnLabel(cell.column)}`);
}

const waitingEstablishments = computed(() => (overview.data?.establishments ?? [])
  .map(establishment => ({ establishment, waiting: waitingDecisions(establishment).length }))
  .filter(item => item.waiting > 0));
const withPeople = computed(() => (overview.data?.establishments ?? []).filter(establishment => establishment.relationships.length > 0));

async function confirmAll(establishment: EstablishmentApplicability) {
  const waiting = waitingDecisions(establishment);
  if (waiting.length === 0) return;
  const done = await bulk.run({ decisions: waiting.map(decision => ({ decisionId: decision.id, outcome: decision.proposed, evidence: null })) });
  if (!done) {
    toast.add({ title: bulk.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.agreements.applicability.confirmed', { count: done.length }, done.length), color: 'success', icon: 'i-lucide-check' });
  await overview.refresh();
}

const since = (decision: DecisionView) => t('huvela.agreements.list.from', { from: format.date(decision.from) });

const empty = computed(() => ({
  icon: 'i-lucide-list-checks',
  title: t('huvela.agreements.applicability.empty.title'),
  description: t('huvela.agreements.applicability.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-rules-applicability"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-list-checks"
        :title="t('huvela.agreements.applicability.title')"
        :description="t('huvela.agreements.applicability.intro')"
      />
    </template>
    <HuvelaRegion
      :query="overview"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UAlert
            v-if="data.pending > 0"
            icon="i-lucide-hourglass"
            color="warning"
            variant="subtle"
            :title="t('huvela.agreements.applicability.pending', { count: data.pending }, data.pending)"
          />
          <UCard v-if="rows.length > 0">
            <ImansSectionHeader
              :title="t('huvela.agreements.grid.title')"
              :level="3"
            />
            <div class="@container">
              <p class="mb-3 hidden flex-wrap items-center gap-1 text-sm text-muted @3xl:flex">
                <span class="flex items-center gap-1"><UKbd value="↑" /><UKbd value="↓" /><UKbd value="←" /><UKbd value="→" /></span>
                <UKbd value="Enter" />
                <span>{{ t('huvela.agreements.grid.keys') }}</span>
              </p>
              <HeatGrid
                :rows="rows"
                :columns="columns"
                :cells="cells"
                :bins="BINS"
                :states="states"
                :caption="t('huvela.agreements.grid.caption')"
              >
                <template #popover="{ cell }">
                  <ApplicabilityBasis
                    v-if="cellOf(cell.row, cell.column)"
                    :cell="cellOf(cell.row, cell.column)!"
                    :establishment="rowLabel(cell.row)"
                    :agreement="columnLabel(cell.column)"
                    :can-confirm="canConfirm"
                    @decide="decideCell(cellOf(cell.row, cell.column)!)"
                  />
                </template>
              </HeatGrid>
            </div>
          </UCard>
          <UCard v-if="canConfirm && waitingEstablishments.length > 0">
            <ImansSectionHeader
              :title="t('huvela.agreements.grid.waiting_title')"
              :description="t('huvela.agreements.grid.waiting_help')"
              :level="3"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in waitingEstablishments"
                :key="item.establishment.id"
                class="flex min-h-12 flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <span class="font-medium text-highlighted">{{ item.establishment.legalEntityName }} · {{ item.establishment.name }}</span>
                  <span class="text-muted"> · {{ t('huvela.agreements.grid.waiting_count', { count: item.waiting }, item.waiting) }}</span>
                </span>
                <UButton
                  :label="t('huvela.agreements.applicability.confirm_all')"
                  :aria-label="t('huvela.agreements.applicability.confirm_all_named', { name: item.establishment.name })"
                  icon="i-lucide-check-check"
                  color="primary"
                  :loading="bulk.pending"
                  @click="confirmAll(item.establishment)"
                />
              </li>
            </ul>
          </UCard>
          <UCard v-if="withPeople.length > 0">
            <ImansSectionHeader
              :title="t('huvela.agreements.applicability.relationships')"
              :description="t('huvela.agreements.applicability.relationships_help')"
              :level="3"
            />
            <div class="flex flex-col gap-4">
              <section
                v-for="establishment in withPeople"
                :key="establishment.id"
                class="flex flex-col gap-2"
              >
                <ImansSectionHeader
                  :title="`${establishment.legalEntityName} · ${establishment.name}`"
                  :level="4"
                />
                <ul class="flex flex-col gap-3">
                  <li
                    v-for="decision in establishment.relationships"
                    :key="decision.id"
                    class="flex flex-col gap-1"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium">{{ decision.personName ?? t('huvela.agreements.individual.unnamed') }}</span>
                      <UBadge
                        :label="t(decisionLabelKey(decision))"
                        :color="decisionColor(decision)"
                        variant="subtle"
                      />
                      <UBadge
                        v-if="decision.trigger !== 'proposal'"
                        :label="t(`huvela.agreements.triggers.${decision.trigger}`)"
                        color="neutral"
                        variant="outline"
                      />
                      <span class="text-sm text-muted">{{ since(decision) }}</span>
                    </div>
                    <p
                      v-if="decision.evidence"
                      class="text-sm"
                    >
                      {{ t('huvela.agreements.decide.evidence') }}: {{ decision.evidence }}
                    </p>
                    <div
                      v-if="canConfirm"
                      class="flex flex-wrap gap-2"
                    >
                      <UButton
                        :label="t('huvela.agreements.decide.action')"
                        :aria-label="t('huvela.agreements.decide.action_named', { name: decision.personName ?? '' })"
                        color="neutral"
                        variant="outline"
                        @click="decide(decision, decision.personName ?? '')"
                      />
                    </div>
                  </li>
                </ul>
              </section>
            </div>
          </UCard>
          <DecisionForm
            v-model:open="decideOpen"
            :decision="deciding"
            :title="decidingTitle"
            @saved="overview.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
    <USlideover
      v-model:open="sheetOpen"
      :title="t('huvela.agreements.grid.cell_title')"
    >
      <template #body>
        <ApplicabilityBasis
          v-if="openedCell"
          :cell="openedCell"
          :establishment="rowLabel(openedCell.row)"
          :agreement="columnLabel(openedCell.column)"
          :can-confirm="canConfirm"
          @decide="openedCell && decideCell(openedCell)"
        />
      </template>
    </USlideover>
  </ImansPage>
</template>
