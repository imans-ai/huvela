<script setup lang="ts">
/**
 * The Service desk's worklist (`/huvela/services`): the requests the viewer reads as a Desk Agent,
 * in the views Mine, Unassigned, Waiting on the person, On hold, To tell, All my Desks and, for
 * Desk Leads, Routing gaps. The list grammar: search by protocol, person or Service; filters for
 * the Service, its category, the Desk, the state, the Legal Entity, how it came and who holds it,
 * in a slideover; everything in the URL. A request the agent cannot open is absent, never redacted;
 * a routing gap shows only its protocol, Legal Entity, Desk and, unless it is confidential, its
 * Service. The row menu opens a request or takes it. A table from `@3xl`, one block per request
 * below it (phone: one column, rows at least `min-h-16`).
 */
import { computed, ref } from 'vue';
import {
  REQUEST_ORIGINS, SERVICE_CATEGORIES, WORKLIST_FILTERS, WORKLIST_STATES, WORKLIST_VIEWS, type WorklistRow, type WorklistView, deskServiceName, deskStateColor,
  localDateTime, useAssignment, useWorklist,
} from '../../../areas/services';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk' }],
  permission: 'huvela.services.handle',
});

const { t, locale } = useI18n();
const toast = useToast();
const route = useRoute();
const router = useRouter();
const KEY = 'huvela.services.worklist';
const view = computed<WorklistView>(() => {
  const asked = typeof route.query.view === 'string' ? route.query.view : '';
  return WORKLIST_VIEWS.find(item => item === asked) ?? 'all';
});
/** The tabs' model: a view in the URL, `all` by default. */
const tab = computed<string>({
  get: () => view.value,
  set: (value: string) => {
    void router.replace({ query: { ...route.query, view: value === 'all' ? undefined : value, page: undefined } });
  },
});
const list = useHuvelaListState({ filters: WORKLIST_FILTERS });
const worklist = useWorklist(list, view);
const filtersOpen = ref(false);
const acting = ref('');
const assignment = useAssignment(acting);

const tabs = computed(() => WORKLIST_VIEWS
  .filter(item => item !== 'routing_gaps' || worklist.data?.lead === true || view.value === 'routing_gaps')
  .map(item => ({ value: item, label: viewLabel(item) })));
function viewLabel(item: WorklistView) {
  return t(item === 'due_today' || item === 'overdue' ? `huvela.services.levels.${item}` : `${KEY}.views.${item}`);
}
const options = computed(() => worklist.data?.options);
const serviceItems = computed(() => (options.value?.services ?? []).map(item => ({ value: item.key, label: deskServiceName(item.labels, locale.value, t) })));
const categoryItems = computed(() => SERVICE_CATEGORIES.map(value => ({ value, label: t(`huvela.services.offer.categories.${value}`) })));
const deskItems = computed(() => (options.value?.desks ?? []).map(item => ({ value: item.key, label: item.name })));
const stateItems = computed(() => WORKLIST_STATES.map(value => ({ value, label: t(`huvela.services.requests.desk_states.${value}`) })));
const entityItems = computed(() => (options.value?.legalEntities ?? []).map(item => ({ value: item.id, label: item.name })));
const originItems = computed(() => REQUEST_ORIGINS.map(value => ({ value, label: t(`huvela.services.requests.origins.${value}`) })));
const ANYONE = 'anyone';
const assigneeItems = computed(() => [
  { value: ANYONE, label: t(`${KEY}.filters.anyone`) },
  { value: 'none', label: t(`${KEY}.unassigned`) },
  ...(options.value?.assignees ?? []).map(item => ({ value: item.personId, label: item.name })),
]);

const columns = computed(() => [
  { accessorKey: 'protocol', header: t(`${KEY}.columns.protocol`) },
  { accessorKey: 'service', header: t(`${KEY}.columns.service`) },
  { accessorKey: 'requesterName', header: t(`${KEY}.columns.requester`) },
  { accessorKey: 'state', header: t(`${KEY}.columns.state`) },
  { accessorKey: 'assignee', header: t(`${KEY}.columns.assignee`) },
  { accessorKey: 'desk', header: t(`${KEY}.columns.desk`) },
  { accessorKey: 'updatedAt', header: t(`${KEY}.columns.updated`) },
  { id: 'actions', header: '' },
]);

const name = (row: WorklistRow) => (row.labels ? deskServiceName(row.labels, locale.value, t) : t(`${KEY}.confidential`));
const link = (row: WorklistRow) => `/huvela/services/requests/${row.id}`;

function open(row: WorklistRow): void {
  if (row.readable) void navigateTo(link(row));
}

async function take(row: WorklistRow): Promise<void> {
  acting.value = row.id;
  const done = await assignment.claim.run({});
  if (!done) {
    toast.add({ title: assignment.claim.message ?? t(`${KEY}.claim_failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.claimed`, { protocol: row.protocol }), color: 'success', icon: 'i-lucide-check' });
  await worklist.refresh();
}

function rowActions(row: WorklistRow) {
  const items: { label: string; icon: string; to?: string; onSelect?: () => void }[] = [];
  if (row.readable) items.push({ label: t(`${KEY}.open`), icon: 'i-lucide-panel-right-open', to: link(row) });
  if (row.readable && row.assignee === null && ['open', 'waiting_requester', 'on_hold'].includes(row.state)) {
    items.push({ label: t(`${KEY}.claim`), icon: 'i-lucide-hand', onSelect: () => void take(row) });
  }
  return [items];
}

const empty = computed(() => ({
  icon: view.value === 'routing_gaps' ? 'i-lucide-route-off' : view.value === 'to_tell' ? 'i-lucide-megaphone' : 'i-lucide-inbox',
  title: t(`${KEY}.empty.${view.value}.title`),
  description: t(`${KEY}.empty.${view.value}.description`),
}));
</script>

<template>
  <ImansPage
    id="huvela-services"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-headset"
        :title="t(`${KEY}.title`)"
        :description="t('huvela.services.nav.desk_description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t(`${KEY}.search`)"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      >
        <template #actions>
          <UButton
            variant="outline"
            color="neutral"
            icon="i-lucide-book-open"
            :label="t('huvela.services.knowledge.title')"
            to="/huvela/services/articles"
          />
          <UButton
            :label="t('huvela.services.appointments.calendar')"
            icon="i-lucide-calendar"
            color="neutral"
            variant="outline"
            to="/huvela/services/appointments"
          />
          <UButton
            variant="outline"
            color="neutral"
            icon="i-lucide-text-quote"
            :label="t(`${KEY}.templates.page`)"
            to="/huvela/services/templates"
          />
          <UButton
            icon="i-lucide-plus"
            :label="t('huvela.services.requests.desk.new')"
            to="/huvela/services/new"
          />
        </template>
      </ImansToolbar>
    </template>
    <div class="flex flex-col gap-4">
      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
      />
      <p
        v-if="view === 'routing_gaps'"
        class="text-sm text-muted"
      >
        {{ t(`${KEY}.gaps_note`) }}
      </p>
      <HuvelaRegion
        :query="worklist"
        :empty="empty"
      >
        <template #default="{ data }">
          <ImansNoResults
            v-if="data.items.length === 0"
            :action-label="t(`${KEY}.clear_filters`)"
            @clear-filters="list.clear()"
          />
          <HuvelaTable
            v-else
            :data="data.items"
            :caption="viewLabel(view)"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="viewLabel(view)"
                :on-select="(_event: Event, row: { original: WorklistRow }) => open(row.original)"
              >
                <template #protocol-cell="{ row }">
                  <NuxtLink
                    v-if="row.original.readable"
                    :to="link(row.original)"
                    class="font-medium text-highlighted hover:underline"
                    @click.stop
                  >
                    {{ row.original.protocol }}
                  </NuxtLink>
                  <span
                    v-else
                    class="font-medium text-highlighted"
                  >{{ row.original.protocol }}</span>
                </template>
                <template #service-cell="{ row }">
                  <span class="flex flex-wrap items-center gap-1">
                    {{ name(row.original) }}
                    <UBadge
                      v-if="row.original.restricted"
                      color="warning"
                      variant="subtle"
                      icon="i-lucide-lock"
                      :label="t('huvela.services.requests.desk.restricted')"
                    />
                  </span>
                </template>
                <template #requesterName-cell="{ row }">
                  <span v-if="row.original.requesterName !== null">{{ row.original.requesterName }}</span>
                  <span
                    v-else
                    class="text-muted"
                  >{{ row.original.legalEntityName }}</span>
                </template>
                <template #state-cell="{ row }">
                  <span class="flex flex-wrap items-center gap-1">
                    <UBadge
                      :color="deskStateColor(row.original.state)"
                      variant="subtle"
                      :label="t(`huvela.services.requests.desk_states.${row.original.state}`)"
                    />
                    <UBadge
                      v-if="row.original.uncovered"
                      color="warning"
                      variant="outline"
                      icon="i-lucide-route-off"
                      :label="t(`${KEY}.gap`)"
                    />
                    <UBadge
                      v-if="row.original.newMessage"
                      color="info"
                      variant="outline"
                      icon="i-lucide-message-circle"
                      :label="t('huvela.services.requests.desk.new_message')"
                    />
                    <UBadge
                      v-if="row.original.toTell > 0"
                      color="warning"
                      variant="outline"
                      icon="i-lucide-megaphone"
                      :label="t('huvela.services.requests.desk.to_tell_count', { count: row.original.toTell }, row.original.toTell)"
                    />
                  </span>
                </template>
                <template #assignee-cell="{ row }">
                  <span
                    v-if="row.original.assignee"
                    class="flex flex-wrap items-center gap-1"
                  >
                    {{ row.original.assignee.name }}
                    <UBadge
                      v-if="row.original.assignee.away"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-plane"
                      :label="t(`${KEY}.away`)"
                    />
                  </span>
                  <span
                    v-else
                    class="text-muted"
                  >{{ t(`${KEY}.unassigned`) }}</span>
                </template>
                <template #desk-cell="{ row }">
                  {{ row.original.desk.name }}
                </template>
                <template #updatedAt-cell="{ row }">
                  {{ localDateTime(row.original.updatedAt, locale) }}
                </template>
                <template #actions-cell="{ row }">
                  <div
                    v-if="rowActions(row.original)[0]!.length > 0"
                    class="flex justify-end"
                    @click.stop
                  >
                    <UDropdownMenu
                      :items="rowActions(row.original)"
                      :content="{ align: 'end' }"
                    >
                      <ImansIconButton
                        icon="i-lucide-ellipsis-vertical"
                        :label="t(`${KEY}.menu`, { protocol: row.original.protocol })"
                        variant="ghost"
                      />
                    </UDropdownMenu>
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-start justify-between gap-2">
                <div class="flex min-h-16 min-w-0 flex-col gap-1 py-3">
                  <NuxtLink
                    v-if="row.readable"
                    :to="link(row)"
                    class="font-medium text-highlighted hover:underline"
                  >
                    {{ name(row) }}
                  </NuxtLink>
                  <span
                    v-else
                    class="font-medium text-highlighted"
                  >{{ name(row) }}</span>
                  <span class="text-sm text-muted">
                    {{ row.protocol }} · {{ row.requesterName ?? row.legalEntityName }} · {{ row.desk.name }}
                  </span>
                  <span class="flex flex-wrap gap-1">
                    <UBadge
                      :color="deskStateColor(row.state)"
                      variant="subtle"
                      :label="t(`huvela.services.requests.desk_states.${row.state}`)"
                    />
                    <UBadge
                      v-if="row.uncovered"
                      color="warning"
                      variant="outline"
                      icon="i-lucide-route-off"
                      :label="t(`${KEY}.gap`)"
                    />
                    <UBadge
                      v-if="row.restricted"
                      color="warning"
                      variant="subtle"
                      icon="i-lucide-lock"
                      :label="t('huvela.services.requests.desk.restricted')"
                    />
                    <UBadge
                      v-if="row.toTell > 0"
                      color="warning"
                      variant="outline"
                      icon="i-lucide-megaphone"
                      :label="t('huvela.services.requests.desk.to_tell_count', { count: row.toTell }, row.toTell)"
                    />
                  </span>
                  <span class="text-sm">{{ row.assignee ? row.assignee.name : t(`${KEY}.unassigned`) }}</span>
                </div>
                <UDropdownMenu
                  v-if="rowActions(row)[0]!.length > 0"
                  :items="rowActions(row)"
                  :content="{ align: 'end' }"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t(`${KEY}.menu`, { protocol: row.protocol })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <template #footer>
      <ImansListFooter
        v-if="worklist.data && worklist.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="worklist.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t(`${KEY}.filters_title`)"
    >
      <template #default="{ draft }">
        <UFormField :label="t(`${KEY}.columns.service`)">
          <ImansMultiSelect
            v-model="draft.service"
            :items="serviceItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.filters.category`)">
          <ImansMultiSelect
            v-model="draft.category"
            :items="categoryItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.columns.desk`)">
          <ImansMultiSelect
            v-model="draft.desk"
            :items="deskItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.columns.state`)">
          <ImansMultiSelect
            v-model="draft.state"
            :items="stateItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.filters.legal_entity`)">
          <ImansMultiSelect
            v-model="draft.legalEntity"
            :items="entityItems"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.filters.origin`)">
          <ImansMultiSelect
            v-model="draft.origin"
            :items="originItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.services.levels.priority')">
          <ImansMultiSelect
            v-model="draft.priority"
            :items="['normal', 'urgent'].map(value => ({ value, label: t(`huvela.services.levels.${value}`) }))"
          />
        </UFormField>
        <UFormField :label="t(`${KEY}.columns.assignee`)">
          <USelect
            :model-value="draft.assignee ?? ANYONE"
            class="w-full"
            :items="assigneeItems"
            @update:model-value="(value: string) => draft.assignee = value === ANYONE ? null : value"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
  </ImansPage>
</template>
