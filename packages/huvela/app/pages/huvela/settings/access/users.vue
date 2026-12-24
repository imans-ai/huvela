<script setup lang="ts">
import { PersonAvatar } from '../../../../kernel/people-port';
/**
 * Settings → Users and links (ADR 0008): the Host Users Huvela has seen sign in, each with the
 * Person their explicit link ties them to (never by matching e-mail), when they were last seen and
 * how many Grants they hold. The list grammar: search by name, e-mail or linked Person, filters for
 * linked or not and with Grants or not in a slideover, all in the URL. A row opens the user in a
 * slideover with their Person link (link, or unlink after a confirmation) and their Grants; its
 * menu does the same.
 */
import { LinkForm, type SeenUserRow, USER_FILTERS, UserDetail, useEnd, useUserSearch } from '../../../../kernel/access';
import { HuvelaRegion, HuvelaTable, useHuvelaListState } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.access.nav.users' }],
  permission: 'huvela.access.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.access.manage'));

const list = useHuvelaListState({ filters: USER_FILTERS });
const users = useUserSearch(list);
const unlinking = useEnd('links');
const filtersOpen = ref(false);
const formOpen = ref(false);
const linkUser = ref<SeenUserRow | null>(null);
const detailId = ref<string | null>(null);
const detailOpen = ref(false);
const detail = computed(() => (users.data?.items ?? []).find(user => user.userId === detailId.value) ?? null);
const linkedItems = computed(() => [
  { value: 'linked', label: t('huvela.access.users.filters.linked') },
  { value: 'not_linked', label: t('huvela.access.users.filters.not_linked') },
]);
const grantItems = computed(() => [
  { value: 'with', label: t('huvela.access.users.filters.with_grants') },
  { value: 'without', label: t('huvela.access.users.filters.without_grants') },
]);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.access.fields.user') },
  { accessorKey: 'person', header: t('huvela.access.fields.person') },
  { accessorKey: 'lastSeenAt', header: t('huvela.access.fields.last_seen') },
  { accessorKey: 'grants', header: t('huvela.access.fields.grants') },
  { id: 'actions', header: '' },
]);

function personOf(row: SeenUserRow): string {
  if (!row.personId) return t('huvela.access.users.not_linked');
  return row.personName ?? t('huvela.access.links.unnamed_person');
}

function open(row: SeenUserRow): void {
  detailId.value = row.userId;
  detailOpen.value = true;
}

function startLink(row: SeenUserRow): void {
  linkUser.value = row;
  formOpen.value = true;
}

function linkDetail(): void {
  if (detail.value) startLink(detail.value);
}

async function unlink(row: SeenUserRow): Promise<void> {
  if (row.link && await unlinking.run(row.link, row.name)) await users.refresh();
}

function rowActions(row: SeenUserRow) {
  const main = [{ label: t('huvela.access.users.details'), icon: 'i-lucide-panel-right-open', onSelect: () => open(row) }];
  if (!canManage.value) return [main];
  const change = row.link
    ? { label: t('huvela.access.links.end'), icon: 'i-lucide-unlink', color: 'error' as const, onSelect: () => unlink(row) }
    : { label: t('huvela.access.links.new'), icon: 'i-lucide-link', onSelect: () => startLink(row) };
  return [main, [change]];
}

async function changed(): Promise<void> {
  await users.refresh();
}

const empty = computed(() => ({
  icon: 'i-lucide-users',
  title: t('huvela.access.users.empty.title'),
  description: t('huvela.access.users.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-access-users"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-users"
        :title="t('huvela.access.nav.users')"
        :description="t('huvela.access.users.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="list.q.value"
        :search-placeholder="t('huvela.access.users.search')"
        :filter-count="list.filterCount.value"
        @filter="filtersOpen = true"
      />
    </template>
    <HuvelaRegion
      :query="users"
      :empty="empty"
    >
      <template #default="{ data }">
        <ImansNoResults
          v-if="data.items.length === 0"
          :action-label="t('huvela.access.users.clear_filters')"
          @clear-filters="list.clear()"
        />
        <HuvelaTable
          v-else
          :data="data.items"
          :caption="t('huvela.access.users.title')"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t('huvela.access.users.title')"
              :on-select="(_event: Event, row: { original: SeenUserRow }) => open(row.original)"
            >
              <template #name-cell="{ row }">
                <div class="flex items-center gap-3">
                  <PersonAvatar
                    :person-id="row.original.personId"
                    :name="row.original.name"
                    size="sm"
                  />
                  <div class="flex min-w-0 flex-col">
                    <button
                      type="button"
                      class="self-start rounded-md text-start font-medium text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      :aria-label="t('huvela.access.users.open_named', { name: row.original.name })"
                      @click.stop="open(row.original)"
                    >
                      {{ row.original.name }}
                    </button>
                    <span
                      v-if="row.original.email"
                      class="text-sm text-muted"
                    >{{ row.original.email }}</span>
                  </div>
                </div>
              </template>
              <template #person-cell="{ row }">
                <span :class="row.original.personId ? '' : 'text-muted'">{{ personOf(row.original) }}</span>
              </template>
              <template #lastSeenAt-cell="{ row }">
                {{ format.instant(row.original.lastSeenAt) }}
              </template>
              <template #grants-cell="{ row }">
                {{ t('huvela.access.users.grant_count', row.original.grants) }}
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
                      :label="t('huvela.access.users.menu', { name: row.original.name })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex items-start justify-between gap-2">
              <button
                type="button"
                class="flex min-h-16 min-w-0 items-start gap-3 rounded-md text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                :aria-label="t('huvela.access.users.open_named', { name: row.name })"
                @click="open(row)"
              >
                <PersonAvatar
                  :person-id="row.personId"
                  :name="row.name"
                  size="sm"
                />
                <span class="flex min-w-0 flex-col gap-1">
                  <span class="break-words font-medium text-highlighted">{{ row.name }}</span>
                  <span
                    v-if="row.email"
                    class="break-words text-sm text-muted"
                  >{{ row.email }}</span>
                  <span class="text-sm">{{ personOf(row) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.access.users.grant_count', row.grants) }} · {{ format.instant(row.lastSeenAt) }}</span>
                </span>
              </button>
              <UDropdownMenu
                :items="rowActions(row)"
                :content="{ align: 'end' }"
              >
                <ImansIconButton
                  icon="i-lucide-ellipsis-vertical"
                  :label="t('huvela.access.users.menu', { name: row.name })"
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
        v-if="users.data && users.data.total > 0"
        v-model:page="list.page.value"
        v-model:page-size="list.pageSize.value"
        :total="users.data.total"
        :page-size-options="[...list.pageSizes]"
      />
    </template>
    <ImansFilterSlideover
      v-model:filters="list.filters.value"
      v-model:open="filtersOpen"
      :empty-filters="list.defaults"
      :title="t('huvela.access.users.filters.title')"
    >
      <template #default="{ draft }">
        <UFormField :label="t('huvela.access.fields.person')">
          <ImansMultiSelect
            v-model="draft.linked"
            :items="linkedItems"
          />
        </UFormField>
        <UFormField :label="t('huvela.access.fields.grants')">
          <ImansMultiSelect
            v-model="draft.grants"
            :items="grantItems"
          />
        </UFormField>
      </template>
    </ImansFilterSlideover>
    <USlideover
      v-model:open="detailOpen"
      :title="detail?.name ?? ''"
      :description="detail?.email ?? undefined"
    >
      <template #body>
        <UserDetail
          v-if="detail"
          :key="detail.userId"
          :user="detail"
          :can-manage="canManage"
          @link="linkDetail()"
          @changed="changed()"
        />
      </template>
    </USlideover>
    <LinkForm
      v-model:open="formOpen"
      :users="linkUser ? [linkUser] : []"
      :user-id="linkUser?.userId ?? null"
      @saved="changed()"
    />
  </ImansPage>
</template>
