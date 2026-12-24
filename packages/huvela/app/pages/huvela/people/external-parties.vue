<script setup lang="ts">
/**
 * External Parties (`/huvela/people/external-parties`): the agencies, service providers, contractor
 * companies, schools and training entities the Organization's contracts name. Search by name or tax
 * ID, filter by role, show archived ones; add, edit, archive and restore. Contract terms name a
 * party through the draft forms.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import {
  EXTERNAL_PARTY_ROLES, type ExternalParty, ExternalPartyForm, type ExternalPartyRole, useArchiveExternalParty, useExternalParties,
} from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.external_parties' }],
  permission: 'huvela.people.manage',
});

const { t } = useI18n();
const toast = useToast();

const ANY = 'any';
const search = ref('');
const role = ref<string>(ANY);
const includeArchived = ref(false);
const filters = computed(() => ({
  text: search.value,
  role: role.value === ANY ? null : role.value as ExternalPartyRole,
  includeArchived: includeArchived.value,
}));
const parties = useExternalParties(filters);
const filtered = computed(() => search.value.trim() !== '' || role.value !== ANY || includeArchived.value);

const roleItems = computed(() => [
  { value: ANY, label: t('huvela.people.relationships_external.parties.any_role') },
  ...EXTERNAL_PARTY_ROLES.map(value => ({ value, label: t(`huvela.people.relationships_external.roles.${value}`) })),
]);

const formOpen = ref(false);
const editing = ref<ExternalParty | null>(null);
const archiving = ref<ExternalParty | null>(null);
const archive = useArchiveExternalParty(() => archiving.value?.id ?? '');

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}

function openEdit(party: ExternalParty) {
  editing.value = party;
  formOpen.value = true;
}

async function toggleArchive(party: ExternalParty) {
  archiving.value = party;
  const done = await archive.run({ archived: !party.archived }, { expectedVersion: party.version });
  archiving.value = null;
  if (!done) {
    toast.add({ title: archive.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: party.archived ? t('huvela.people.relationships_external.parties.restored_notice') : t('huvela.people.relationships_external.parties.archived_notice'), color: 'success' });
  await parties.refresh();
}

async function saved() {
  toast.add({ title: t('huvela.people.relationships_external.parties.saved'), color: 'success' });
  await parties.refresh();
}

const roleList = (party: ExternalParty) => party.roles.map(item => t(`huvela.people.relationships_external.roles.${item}`)).join(', ');

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.people.relationships_external.parties.columns.name') },
  { accessorKey: 'roles', header: t('huvela.people.relationships_external.parties.columns.roles') },
  { accessorKey: 'taxId', header: t('huvela.people.relationships_external.parties.columns.tax_id') },
  { accessorKey: 'country', header: t('huvela.people.relationships_external.parties.columns.country') },
  { id: 'actions', header: t('huvela.people.relationships_external.parties.columns.actions') },
]);

const empty = computed(() => (filtered.value
  ? { icon: 'i-lucide-search-x', title: t('huvela.people.relationships_external.parties.empty_search'), description: '' }
  : { icon: 'i-lucide-building-2', title: t('huvela.people.relationships_external.parties.empty_title'), description: t('huvela.people.relationships_external.parties.empty_description') }));
</script>

<template>
  <ImansPage
    id="huvela-people-external-parties"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-building-2"
        :title="t('huvela.people.relationships_external.title')"
        :description="t('huvela.people.relationships_external.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar
        v-model:search="search"
        :search-placeholder="t('huvela.people.relationships_external.parties.search')"
      >
        <template #filters>
          <USelect
            v-model="role"
            :items="roleItems"
            :aria-label="t('huvela.people.relationships_external.parties.role_filter')"
          />
          <USwitch
            v-model="includeArchived"
            :label="t('huvela.people.relationships_external.parties.include_archived')"
          />
        </template>
        <template #actions>
          <UButton
            :label="t('huvela.people.relationships_external.parties.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="openCreate"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="parties"
      :empty="empty"
    >
      <template #default="{ data }">
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ t('huvela.people.relationships_external.parties.count', data.parties.length) }}
        </p>
        <HuvelaTable
          :data="data.parties"
          :caption="t('huvela.people.relationships_external.title')"
        >
          <template #table>
            <UTable
              :data="[...data.parties]"
              :columns="columns"
              :caption="t('huvela.people.relationships_external.title')"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ row.original.name }}</span>
                  <UBadge
                    v-if="row.original.type === 'natural_person'"
                    :label="t('huvela.people.relationships_external.types.natural_person')"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="row.original.archived"
                    :label="t('huvela.people.relationships_external.parties.archived')"
                    color="neutral"
                    variant="subtle"
                  />
                </div>
              </template>
              <template #roles-cell="{ row }">
                {{ roleList(row.original) }}
              </template>
              <template #taxId-cell="{ row }">
                <span class="tabular-nums">{{ row.original.taxIdFormatted ?? '' }}</span>
              </template>
              <template #actions-cell="{ row }">
                <div class="flex justify-end gap-2">
                  <UButton
                    v-if="!row.original.archived"
                    :label="t('huvela.people.relationships_external.parties.edit')"
                    :aria-label="t('huvela.people.relationships_external.parties.edit_named', { name: row.original.name })"
                    color="neutral"
                    variant="outline"
                    @click="openEdit(row.original)"
                  />
                  <UButton
                    :label="row.original.archived ? t('huvela.people.relationships_external.parties.restore') : t('huvela.people.relationships_external.parties.archive')"
                    :aria-label="t(row.original.archived ? 'huvela.people.relationships_external.parties.restore_named' : 'huvela.people.relationships_external.parties.archive_named', { name: row.original.name })"
                    :loading="archive.pending && archiving?.id === row.original.id"
                    color="neutral"
                    variant="outline"
                    @click="toggleArchive(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <UBadge
                  v-if="row.archived"
                  :label="t('huvela.people.relationships_external.parties.archived')"
                  color="neutral"
                  variant="subtle"
                />
              </div>
              <span class="text-sm text-muted">{{ roleList(row) }}</span>
              <span
                v-if="row.taxIdFormatted"
                class="text-sm tabular-nums text-muted"
              >{{ row.taxIdFormatted }} · {{ row.country }}</span>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="!row.archived"
                  :label="t('huvela.people.relationships_external.parties.edit')"
                  :aria-label="t('huvela.people.relationships_external.parties.edit_named', { name: row.name })"
                  color="neutral"
                  variant="outline"
                  @click="openEdit(row)"
                />
                <UButton
                  :label="row.archived ? t('huvela.people.relationships_external.parties.restore') : t('huvela.people.relationships_external.parties.archive')"
                  :aria-label="t(row.archived ? 'huvela.people.relationships_external.parties.restore_named' : 'huvela.people.relationships_external.parties.archive_named', { name: row.name })"
                  :loading="archive.pending && archiving?.id === row.id"
                  color="neutral"
                  variant="outline"
                  @click="toggleArchive(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <ExternalPartyForm
      v-model:open="formOpen"
      :party="editing"
      @saved="saved"
    />
  </ImansPage>
</template>
