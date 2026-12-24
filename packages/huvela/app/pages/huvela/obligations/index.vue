<script setup lang="ts">
/**
 * The obligations register (`/huvela/obligations`; ADR 0053): every Obligation of the Organization
 * the viewer may see, by due date, with filters by Legal Entity, Agenda Family, state, urgency and
 * kind (duty or filing). Each row tells a delivery on someone's word from one with the
 * counterparty's receipt; nothing is painted done until its evidence is. The month view is the DP
 * calendar's month grid over the same filters (the register is its authoritative source for its
 * families), and the calendar page shows every other source beside it.
 */
import {
  type ObligationRow, type StateFilter, type Urgency, type WorklistFilters, ObligationList, OBLIGATION_STATES, URGENCIES, activeFilters, defaultFilters,
  progressBadge, urgencyBadge, useObligations,
} from '../../../areas/obligations';
import { AgendaMonth, type AgendaFilters, type AgendaItemView, monthBounds, shiftMonth, useAgenda } from '../../../kernel/agenda';
import { HuvelaRegion } from '../../../kernel/screens';
import { useStructureChoices } from '../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.obligations.nav.obligations' }],
  permission: 'huvela.obligations.view',
});

const { t } = useI18n();
const session = useImansSession();
const canConfigure = computed(() => session.can('huvela.obligations.configure'));

const ALL = 'all';
/** The families the register answers for, with the Organization's own. */
const FAMILIES = ['esocial', 'fgts', 'taxes', 'annual_statements', 'terminations', 'organization'] as const;
const today = new Date().toISOString().slice(0, 10);

const view = ref<'list' | 'month'>('list');
const month = ref(today.slice(0, 7));
const legalEntity = ref(ALL);
const family = ref(ALL);
const state = ref<StateFilter>('live');
const urgency = ref(ALL);
const kind = ref(ALL);

const filters = computed((): WorklistFilters => ({
  legalEntityId: legalEntity.value === ALL ? null : legalEntity.value,
  family: family.value === ALL ? null : family.value,
  state: state.value,
  urgency: urgency.value === ALL ? null : urgency.value as Urgency,
  kind: kind.value === 'duty' || kind.value === 'filing' ? kind.value : null,
}));

const filtered = computed(() => activeFilters(filters.value) > 0);
const obligations = useObligations(filters);
const structure = useStructureChoices();
const entityNames = computed(() => Object.fromEntries((structure.data?.legalEntities ?? []).map(entity => [entity.id, entity.name])));

const agendaFilters = computed((): AgendaFilters => ({
  ...monthBounds(month.value),
  legalEntityId: filters.value.legalEntityId,
  family: filters.value.family,
  responsible: null,
  timing: [],
}));
const agenda = useAgenda(agendaFilters);
const registerItems = computed(() => (agenda.data?.items ?? []).filter(item => item.sourceCode === 'obligations.register'));
const monthLabel = computed(() => t('huvela.obligations.register.page.month', { month: t(`huvela.obligations.definitions.months.${Number(month.value.slice(5, 7))}`), year: month.value.slice(0, 4) }));

const viewItems = computed(() => [
  { value: 'list', label: t('huvela.obligations.register.page.views.list') },
  { value: 'month', label: t('huvela.obligations.register.page.views.month') },
]);
const legalEntityItems = computed(() => [
  { value: ALL, label: t('huvela.obligations.register.page.filters.all_entities') },
  ...(structure.data?.legalEntities ?? []).map(entity => ({ value: entity.id, label: entity.name })),
]);
const familyItems = computed(() => [
  { value: ALL, label: t('huvela.obligations.register.page.filters.all_families') },
  ...FAMILIES.map(code => ({ value: code, label: t(`huvela.agenda.families.${code}`) })),
]);
const stateItems = computed(() => [
  { value: 'live', label: t('huvela.obligations.register.page.filters.live') },
  { value: 'all', label: t('huvela.obligations.register.page.filters.all_states') },
  ...OBLIGATION_STATES.map(value => ({ value, label: t(`huvela.obligations.register.states.${value}`) })),
]);
const urgencyItems = computed(() => [
  { value: ALL, label: t('huvela.obligations.register.page.filters.any_urgency') },
  ...URGENCIES.map(value => ({ value, label: t(`huvela.obligations.register.urgency.${value}`) })),
]);
const kindItems = computed(() => [
  { value: ALL, label: t('huvela.obligations.register.page.filters.all_kinds') },
  { value: 'duty', label: t('huvela.obligations.register.kinds.duty') },
  { value: 'filing', label: t('huvela.obligations.register.kinds.filing') },
]);

function clearFilters() {
  const initial = defaultFilters();
  legalEntity.value = ALL;
  family.value = ALL;
  state.value = initial.state;
  urgency.value = ALL;
  kind.value = ALL;
}

/** How many rows of the list are at each urgency, and how many wait for their evidence. */
const summary = computed(() => {
  const rows: readonly ObligationRow[] = obligations.data ?? [];
  return {
    overdue: rows.filter(row => row.urgency === 'overdue').length,
    dueSoon: rows.filter(row => row.urgency === 'due_soon' || row.urgency === 'due_today').length,
    evidenceMissing: rows.filter(row => row.state === 'delivered').length,
    decisions: rows.filter(row => row.decisionNeeded).length,
  };
});

const empty = computed(() => ({
  icon: 'i-lucide-calendar-check',
  title: t('huvela.obligations.register.page.empty.title'),
  description: t('huvela.obligations.register.page.empty.description'),
}));

function openFromMonth(item: AgendaItemView) {
  if (item.link) void navigateTo(item.link);
}
</script>

<template>
  <ImansPage
    id="huvela-obligations"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <div class="flex flex-wrap items-end gap-4">
            <UFormField
              name="view"
              :label="t('huvela.obligations.register.page.filters.view')"
            >
              <USelect
                v-model="view"
                :items="viewItems"
              />
            </UFormField>
            <UFormField
              v-if="legalEntityItems.length > 2"
              name="legalEntity"
              :label="t('huvela.obligations.register.page.filters.legal_entity')"
            >
              <USelect
                v-model="legalEntity"
                :items="legalEntityItems"
              />
            </UFormField>
            <UFormField
              name="family"
              :label="t('huvela.obligations.register.page.filters.family')"
            >
              <USelect
                v-model="family"
                :items="familyItems"
              />
            </UFormField>
            <template v-if="view === 'list'">
              <UFormField
                name="state"
                :label="t('huvela.obligations.register.page.filters.state')"
              >
                <USelect
                  v-model="state"
                  :items="stateItems"
                />
              </UFormField>
              <UFormField
                name="urgency"
                :label="t('huvela.obligations.register.page.filters.urgency')"
              >
                <USelect
                  v-model="urgency"
                  :items="urgencyItems"
                />
              </UFormField>
              <UFormField
                name="kind"
                :label="t('huvela.obligations.register.page.filters.kind')"
              >
                <USelect
                  v-model="kind"
                  :items="kindItems"
                />
              </UFormField>
            </template>
          </div>
        </template>
        <template #trailing>
          <UButton
            :label="t('huvela.obligations.register.page.calendar')"
            to="/huvela/agenda"
            icon="i-lucide-calendar-days"
            color="neutral"
            variant="outline"
          />
          <UButton
            v-if="canConfigure"
            :label="t('huvela.obligations.register.page.settings')"
            to="/huvela/settings/obligations"
            icon="i-lucide-settings"
            color="neutral"
            variant="outline"
          />
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.obligations.register.page.intro') }}
    </p>
    <template v-if="view === 'list'">
      <HuvelaRegion :query="obligations">
        <template #default="{ data }">
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap gap-2">
              <UBadge
                :label="t('huvela.obligations.register.page.summary.overdue', { count: summary.overdue })"
                :color="urgencyBadge('overdue').color"
                :icon="urgencyBadge('overdue').icon"
                variant="subtle"
              />
              <UBadge
                :label="t('huvela.obligations.register.page.summary.due_soon', { count: summary.dueSoon })"
                :color="urgencyBadge('due_soon').color"
                :icon="urgencyBadge('due_soon').icon"
                variant="subtle"
              />
              <UBadge
                :label="t('huvela.obligations.register.page.summary.evidence_missing', { count: summary.evidenceMissing })"
                :color="progressBadge({ state: 'delivered', evidence: 'claimed', completion: 'receipt', decisionNeeded: false }).color"
                :icon="progressBadge({ state: 'delivered', evidence: 'claimed', completion: 'receipt', decisionNeeded: false }).icon"
                variant="subtle"
              />
              <UBadge
                v-if="summary.decisions > 0"
                :label="t('huvela.obligations.register.page.summary.decisions', { count: summary.decisions })"
                color="warning"
                icon="i-lucide-circle-help"
                variant="subtle"
              />
            </div>
            <ImansEmptyState
              v-if="data.length === 0 && !filtered"
              :icon="empty.icon"
              :heading-level="2"
              :title="empty.title"
              :description="empty.description"
            />
            <ImansNoResults
              v-else-if="data.length === 0"
              :title="t('huvela.obligations.register.page.no_results.title')"
              :description="t('huvela.obligations.register.page.no_results.description')"
              @clear-filters="clearFilters"
            />
            <ObligationList
              v-else
              :rows="data"
              :entity-names="entityNames"
            />
          </div>
        </template>
      </HuvelaRegion>
    </template>
    <template v-else>
      <div class="flex items-center gap-2">
        <ImansIconButton
          icon="i-lucide-chevron-left"
          :label="t('huvela.obligations.register.page.previous_month')"
          @click="month = shiftMonth(month, -1)"
        />
        <span class="font-medium text-highlighted">{{ monthLabel }}</span>
        <ImansIconButton
          icon="i-lucide-chevron-right"
          :label="t('huvela.obligations.register.page.next_month')"
          @click="month = shiftMonth(month, 1)"
        />
      </div>
      <HuvelaRegion :query="agenda">
        <template #default>
          <ImansEmptyState
            v-if="registerItems.length === 0"
            icon="i-lucide-calendar-check"
            :heading-level="2"
            :title="t('huvela.obligations.register.page.month_empty.title')"
            :description="t('huvela.obligations.register.page.month_empty.description')"
          />
          <AgendaMonth
            v-else
            :month="month"
            :items="registerItems"
            @open="openFromMonth"
          />
        </template>
      </HuvelaRegion>
    </template>
  </ImansPage>
</template>
