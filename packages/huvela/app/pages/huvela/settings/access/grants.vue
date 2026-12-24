<script setup lang="ts">
/**
 * Settings → Grants (ADR 0008): who holds which Access Profile over which population, from when to
 * when and why. Search by holder or profile; filters for state (in force and scheduled by default),
 * profile, kind and a Legal Entity the population reaches, in a slideover; search, filters and
 * paging live in the URL, so a filtered list is a link. A row opens the Grant read-only; its menu
 * also ends it, confirmed with the holder's and the profile's names. A Grant is ended, never
 * changed. A Grant issued by an area command shows as its population the people that area assigns;
 * ending it here is allowed, and the area is told. A table from `@3xl`, one block per Grant below.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../../kernel/screens';
import {
  EMPTY_GRANT_FILTERS, GRANT_FILTERS, GRANT_KINDS, GRANT_PAGE_SIZES, GrantDetail, type GrantFilters, GrantForm, type GrantListState, type GrantRow, activeFilterCount, areaName,
  grantDays, grantListFromQuery, grantListQuery, profileName, useEnd, useGrantPage, useProfiles, useSeenUsers,
} from '../../../../kernel/access';
import { useLegalEntities } from '../../../../kernel/structure';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.access.nav.grants' }],
  permission: 'huvela.access.view',
});

const { t, te } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.access.manage'));

const list = computed(() => grantListFromQuery(route.query));
function update(patch: Partial<GrantListState>): void {
  void navigateTo({ query: grantListQuery({ ...list.value, ...patch }) }, { replace: true });
}

const search = ref(list.value.q);
let typing: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    if (value.trim() !== list.value.q.trim()) update({ q: value, page: 1 });
  }, 300);
});
watch(() => list.value.q, (value) => {
  if (value.trim() !== search.value.trim()) search.value = value;
});

const filters = computed<GrantFilters>({
  get: () => list.value.filters,
  set: value => update({ filters: value, page: 1 }),
});
const filterCount = computed(() => activeFilterCount(list.value.filters));
const filtersOpen = ref(false);
const page = computed({
  get: () => list.value.page,
  set: (value: number) => update({ page: value }),
});
const pageSize = computed({
  get: () => list.value.pageSize,
  set: (value: number) => update({ pageSize: value, page: 1 }),
});

const profiles = useProfiles();
const users = useSeenUsers();
const entities = useLegalEntities(true);
const grants = useGrantPage(list, () => profiles.data ?? []);
const ending = useEnd('grants');
const formOpen = ref(false);

/** A select item cannot carry an empty value: "any" stands for no filter. */
const ANY = '__any__';
const anyItem = computed(() => ({ value: ANY, label: t('huvela.access.grants.filters.any') }));
const stateItems = computed(() => GRANT_FILTERS.map(value => ({ value, label: t(`huvela.access.grants.filters.${value}`) })));
const profileItems = computed(() => [anyItem.value, ...(profiles.data ?? []).map(profile => ({ value: profile.id, label: profileName(profile, t) }))]);
const kindItems = computed(() => [anyItem.value, ...GRANT_KINDS.map(value => ({ value, label: t(`huvela.access.kinds.${value}`) }))]);
const entityItems = computed(() => [anyItem.value, ...(entities.data ?? []).map(entity => ({ value: entity.id, label: entity.displayName }))]);
const orAny = (value: string | null) => value ?? ANY;
const orNull = (value: string) => (value === ANY ? null : value);
function setProfile(draft: GrantFilters, value: string): void {
  draft.profileId = orNull(value);
}
function setKind(draft: GrantFilters, value: string): void {
  draft.kind = GRANT_KINDS.find(kind => kind === value) ?? null;
}
function setEntity(draft: GrantFilters, value: string): void {
  draft.legalEntityId = orNull(value);
}

const STATE_COLORS = { in_force: 'success', scheduled: 'info', expired: 'neutral', ended: 'neutral' } as const;
const entityNames = computed(() => new Map((entities.data ?? []).map(entity => [entity.id, entity.displayName])));
const holder = (row: GrantRow) => row.userName ?? row.userId;

function population(row: GrantRow): string {
  // A Grant issued by an area command covers the people that area assigns, not every legal entity.
  if (row.issuedBy) return t('huvela.access.grants.area_population', { area: areaName(row.issuedBy.area, t, te) });
  if (row.legalEntityIds === null) return t('huvela.access.grants.every_legal_entity');
  const names = row.legalEntityIds.map(id => entityNames.value.get(id));
  if (names.length <= 2 && names.every(name => name !== undefined)) return names.join(', ');
  return t('huvela.access.grants.legal_entity_count', row.legalEntityIds.length);
}

function period(row: GrantRow): string {
  const days = grantDays(row);
  if (days === null) return t('huvela.access.grants.period_hours', { from: format.instant(row.startsAt), until: row.endsAt ? format.instant(row.endsAt) : '' });
  return days.until === null
    ? t('huvela.access.grants.period_open', { from: format.date(days.from) })
    : t('huvela.access.grants.period', { from: format.date(days.from), until: format.date(days.until) });
}

const detail = ref<GrantRow | null>(null);
const detailOpen = ref(false);
function open(row: GrantRow): void {
  detail.value = row;
  detailOpen.value = true;
}

async function end(row: GrantRow) {
  if (await ending.run(row, holder(row), { profile: profileName(row.profile, t) })) await grants.refresh();
}

function rowActions(row: GrantRow) {
  const main = [{ label: t('huvela.access.grants.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(row) }];
  if (!canManage.value || (row.state !== 'in_force' && row.state !== 'scheduled')) return [main];
  return [main, [{ label: t('huvela.access.grants.end'), icon: 'i-lucide-circle-stop', color: 'error' as const, onSelect: () => void end(row) }]];
}

const columns = computed(() => [
  { accessorKey: 'user', header: t('huvela.access.fields.user') },
  { accessorKey: 'profile', header: t('huvela.access.fields.profile') },
  { accessorKey: 'population', header: t('huvela.access.fields.population') },
  { accessorKey: 'period', header: t('huvela.access.fields.period') },
  { accessorKey: 'state', header: t('huvela.access.fields.state') },
  { id: 'actions', header: blankTableHeader },
]);

function clearAll(): void {
  search.value = '';
  update({ q: '', filters: { ...EMPTY_GRANT_FILTERS }, page: 1 });
}

const empty = computed(() => ({
  icon: 'i-lucide-key-round',
  title: t('huvela.access.grants.empty.title'),
  description: canManage.value ? t('huvela.access.grants.empty.description') : t('huvela.access.grants.empty.description_view'),
}));
</script>

<template>
  <ImansPage
    id="huvela-access-grants"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="search"
        :search-placeholder="t('huvela.access.grants.search')"
        :filter-count="filterCount"
        @filter="filtersOpen = true"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.access.grants.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="grants"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.access.grants.clear_filters')"
          @clear-filters="clearAll"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.access.nav.grants')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.access.nav.grants')"
              :on-select="(_event: Event, row: { original: GrantRow }) => open(row.original)"
            >
              <template #user-cell="{ row }">
                <button
                  type="button"
                  class="flex flex-col rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.access.grants.open_named', { name: holder(row.original), profile: profileName(row.original.profile, t) })"
                  @click="open(row.original)"
                >
                  <span class="font-medium text-highlighted">{{ holder(row.original) }}</span>
                  <span class="line-clamp-1 text-sm text-muted">{{ row.original.reason }}</span>
                </button>
              </template>
              <template #profile-cell="{ row }">
                <div class="flex flex-col">
                  <span>{{ profileName(row.original.profile, t) }}</span>
                  <span class="text-sm text-muted">
                    {{ t(`huvela.access.kinds.${row.original.kind}`) }} · {{ t('huvela.access.profiles.version', { number: row.original.profile.version }) }}
                  </span>
                </div>
              </template>
              <template #population-cell="{ row }">
                {{ population(row.original) }}
              </template>
              <template #period-cell="{ row }">
                {{ period(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.access.grants.states.${row.original.state}`)"
                  :color="STATE_COLORS[row.original.state]"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div class="flex justify-end">
                  <UDropdownMenu
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.access.grants.menu', { name: holder(row.original), profile: profileName(row.original.profile, t) })"
                      variant="ghost"
                      :loading="ending.pending"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <div class="flex items-start justify-between gap-2">
                <button
                  type="button"
                  class="flex min-w-0 flex-col rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :aria-label="t('huvela.access.grants.open_named', { name: holder(row), profile: profileName(row.profile, t) })"
                  @click="open(row)"
                >
                  <span class="font-medium text-highlighted">{{ holder(row) }}</span>
                  <span class="text-sm">{{ profileName(row.profile, t) }} · {{ t(`huvela.access.kinds.${row.kind}`) }}</span>
                </button>
                <UDropdownMenu
                  :items="rowActions(row)"
                  :content="{ align: 'end' }"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t('huvela.access.grants.menu', { name: holder(row), profile: profileName(row.profile, t) })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
              <span class="text-sm text-muted">{{ population(row) }}</span>
              <span class="text-sm text-muted">{{ period(row) }}</span>
              <div>
                <UBadge
                  :label="t(`huvela.access.grants.states.${row.state}`)"
                  :color="STATE_COLORS[row.state]"
                  variant="subtle"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <template #footer>
      <ImansListFooter
        v-if="grants.data && grants.data.total > 0"
        v-model:page="page"
        v-model:page-size="pageSize"
        :total="grants.data.total"
        :page-size-options="[...GRANT_PAGE_SIZES]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="filters"
      v-model:open="filtersOpen"
      :empty-filters="EMPTY_GRANT_FILTERS"
      :title="t('huvela.access.grants.filters.title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.access.fields.state')">
          <USelect
            v-model="draft.state"
            :items="stateItems"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t('huvela.access.fields.profile')">
          <USelect
            :model-value="orAny(draft.profileId)"
            :items="profileItems"
            class="w-full"
            @update:model-value="(value: string) => setProfile(draft, value)"
          />
        </UFormField>
        <UFormField :label="t('huvela.access.fields.kind')">
          <USelect
            :model-value="orAny(draft.kind)"
            :items="kindItems"
            class="w-full"
            @update:model-value="(value: string) => setKind(draft, value)"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.access.grants.filters.legal_entity')"
          :description="t('huvela.access.grants.filters.legal_entity_help')"
        >
          <USelect
            :model-value="orAny(draft.legalEntityId)"
            :items="entityItems"
            class="w-full"
            @update:model-value="(value: string) => setEntity(draft, value)"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail ? t('huvela.access.grants.detail_title', { name: holder(detail) }) : ''"
      :description="detail ? profileName(detail.profile, t) : undefined"
    >
      <template #body>
        <GrantDetail
          v-if="detail"
          :key="detail.id"
          :grant-id="detail.id"
        />
      </template>
    </USlideover>
    <GrantForm
      v-model:open="formOpen"
      :users="users.data ?? []"
      :profiles="profiles.data ?? []"
      @saved="grants.refresh()"
    />
  </ImansPage>
</template>
