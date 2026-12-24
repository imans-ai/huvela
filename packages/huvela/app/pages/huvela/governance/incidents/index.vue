<script setup lang="ts">
/**
 * Governance → Incident records (Resolução CD/ANPD 15/2024): every incident that affected personal
 * data, communicated or not, open ones first, with the communications each still owes. The list
 * grammar: search by protocol, title or description, filters for state (not closed by default),
 * Data Class and the day the Organization became aware in a slideover, all in the URL. A row opens
 * the incident's page; its menu also assesses it, or closes an assessed one (confirmed, with its
 * protocol).
 *
 * The nearest deadline of a communication still owed is a countdown with its date, "Overdue" once
 * past.
 */
import {
  AssessIncidentForm, DATA_CLASSES, DUTY_COLORS, DeadlineBadge, INCIDENT_DEFAULTS, INCIDENT_FILTERS, INCIDENT_STATES, IncidentForm, type IncidentRow, codeItems,
  deadlineToday, nearestDuty, useIncidents,
} from '../../../../areas/governance';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.incidents' }],
  permission: 'huvela.governance.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.incidents.manage'));
const list = useHuvelaListState({ filters: INCIDENT_FILTERS, defaults: INCIDENT_DEFAULTS });
const incidents = useIncidents(list);
const formOpen = ref(false);
const filtersOpen = ref(false);
const assessOpen = ref(false);
const target = ref<IncidentRow | null>(null);
const today = new Date();
const deadlineDay = deadlineToday(today);
const closing = useHuvelaCommand<Record<string, never>, IncidentRow>('POST', () => `/api/huvela/ui/governance/incidents/${target.value?.id ?? ''}/close`);

const stateItems = computed(() => codeItems(INCIDENT_STATES, code => t(`huvela.governance.incident_states.${code}`)));
const classItems = computed(() => codeItems(DATA_CLASSES, code => t(`huvela.access.classes.${code}`)));

const columns = computed(() => [
  { accessorKey: 'protocol', header: t('huvela.governance.fields.protocol') },
  { accessorKey: 'title', header: t('huvela.governance.fields.title') },
  { accessorKey: 'awareOn', header: t('huvela.governance.fields.aware_on') },
  { accessorKey: 'state', header: t('huvela.governance.fields.state') },
  { id: 'nearest', header: t('huvela.governance.incidents.columns.nearest') },
  { accessorKey: 'duties', header: t('huvela.governance.incidents.columns.communications') },
  { id: 'actions', header: '' },
]);

const dutyLabel = (duty: IncidentRow['duties'][number]) => `${t(`huvela.governance.duties.${duty.duty}`)}: ${t(`huvela.governance.duty_standings.${duty.standing}`)}`;
const pageOf = (row: IncidentRow) => `/huvela/governance/incidents/${row.id}`;

function rowActions(row: IncidentRow) {
  const main = [{ label: t('huvela.governance.list.open'), icon: 'i-lucide-arrow-right', onSelect: () => void navigateTo(pageOf(row)) }];
  if (!canManage.value || row.state === 'closed') return [main];
  const lifecycle = [{
    label: row.state === 'open' ? t('huvela.governance.incidents.assess.action') : t('huvela.governance.incidents.assess.again'),
    icon: 'i-lucide-scale',
    onSelect: () => startAssess(row),
  }];
  if (row.state === 'assessed') {
    lifecycle.push({ label: t('huvela.governance.incidents.close.action'), icon: 'i-lucide-circle-check', onSelect: () => void close(row) });
  }
  return [main, lifecycle];
}

function startAssess(row: IncidentRow): void {
  target.value = row;
  assessOpen.value = true;
}

async function close(row: IncidentRow) {
  const confirmed = await confirm({
    title: t('huvela.governance.incidents.close.title', { protocol: row.protocol }),
    description: t('huvela.governance.incidents.close.description'),
    confirmLabel: t('huvela.governance.incidents.close.confirm'),
  });
  if (!confirmed) return;
  target.value = row;
  const done = await closing.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: closing.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.governance.incidents.close.done'), color: 'success', icon: 'i-lucide-check' });
  await incidents.refresh();
}

async function saved(incident: IncidentRow) {
  await navigateTo(pageOf(incident));
}

const empty = computed(() => ({
  icon: 'i-lucide-siren',
  title: t('huvela.governance.incidents.empty.title'),
  description: t('huvela.governance.incidents.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-incidents"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-siren"
        :title="t('huvela.governance.nav.incidents')"
        :description="t('huvela.governance.incidents.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.governance.incidents.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.governance.incidents.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="incidents"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.governance.list.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.governance.nav.incidents')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.governance.nav.incidents')"
              :on-select="(_event: Event, row: { original: IncidentRow }) => navigateTo(pageOf(row.original))"
            >
              <template #protocol-cell="{ row }">
                <NuxtLink
                  :to="pageOf(row.original)"
                  class="font-medium text-highlighted underline-offset-4 hover:underline"
                  @click.stop
                >
                  {{ row.original.protocol }}
                </NuxtLink>
              </template>
              <template #awareOn-cell="{ row }">
                {{ format.date(row.original.awareOn) }}
              </template>
              <template #state-cell="{ row }">
                {{ t(`huvela.governance.incident_states.${row.original.state}`) }}
              </template>
              <template #nearest-cell="{ row }">
                <DeadlineBadge
                  v-if="nearestDuty(row.original)?.dueOn"
                  :due-on="nearestDuty(row.original)?.dueOn ?? ''"
                  :today="deadlineDay"
                />
                <span
                  v-else
                  class="text-sm text-muted"
                >—</span>
              </template>
              <template #duties-cell="{ row }">
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    v-for="duty in row.original.duties"
                    :key="duty.duty"
                    :label="dutyLabel(duty)"
                    :color="DUTY_COLORS[duty.standing]"
                    variant="subtle"
                  />
                  <span
                    v-if="row.original.duties.length === 0"
                    class="text-sm text-muted"
                  >{{ row.original.relevantRisk === false ? t('huvela.governance.incidents.none_owed') : '—' }}</span>
                </div>
              </template>
              <template #actions-cell="{ row }">
                <div
                  class="flex justify-end"
                  @click.stop
                >
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.governance.incidents.menu', { protocol: row.original.protocol })"
                      variant="ghost"
                      :loading="closing.pending && target?.id === row.original.id"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <NuxtLink
                :to="pageOf(row)"
                class="flex min-h-16 min-w-0 flex-col gap-1"
              >
                <span class="font-medium text-highlighted">{{ row.title }}</span>
                <span class="text-sm text-muted">{{ row.protocol }} · {{ format.date(row.awareOn) }} · {{ t(`huvela.governance.incident_states.${row.state}`) }}</span>
                <DeadlineBadge
                  v-if="nearestDuty(row)?.dueOn"
                  :due-on="nearestDuty(row)?.dueOn ?? ''"
                  :today="deadlineDay"
                />
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    v-for="duty in row.duties"
                    :key="duty.duty"
                    :label="dutyLabel(duty)"
                    :color="DUTY_COLORS[duty.standing]"
                    variant="subtle"
                  />
                </div>
              </NuxtLink>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.governance.incidents.menu', { protocol: row.protocol })"
                  variant="ghost"
                />
              </UDropdownMenu>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="incidents.data && incidents.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="incidents.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.governance.list.filters_title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.governance.fields.state')">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.data_classes')">
          <ImansMultiSelect
            v-model="draft.dataClass"
            :items="classItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.governance.fields.aware_on')">
          <ImansDateRangePicker
            v-model="draft.period"
            clearable
            :max-date="today"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <IncidentForm
      v-model:open="formOpen"
      @saved="saved"
    />
    <AssessIncidentForm
      v-if="target"
      v-model:open="assessOpen"
      :incident="target"
      @saved="incidents.refresh()"
    />
  </ImansPage>
</template>
