<script setup lang="ts">
/**
 * Requisitions (`/huvela/recruiting/requisitions`): every Hiring Requisition inside the viewer's
 * Grants, with its state, place, Job and Slots, filtered by state or text; a specialist drafts a
 * new one. A table from `@3xl`, one block per requisition below.
 */
import { computed, ref } from 'vue';
import { REQUISITION_STATES, RequisitionForm, type RequisitionResult, type RequisitionSummary, stateColor, useRequisitions } from '../../../../areas/recruiting';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.requisitions' }],
  permission: 'huvela.recruiting.view',
});

const { t } = useI18n();
const session = useImansSession();
const canDraft = computed(() => session.can('huvela.recruiting.requisitions_manage'));
const search = ref('');
const state = ref('all');
const filters = computed(() => ({ search: search.value.trim() || undefined, state: state.value === 'all' ? undefined : state.value }));
const rows = useRequisitions(filters);
const formOpen = ref(false);

const stateItems = computed(() => [{ value: 'all', label: t('huvela.recruiting.requisitions.list.all_states') }, ...REQUISITION_STATES.map(value => ({ value, label: t(`huvela.recruiting.requisitions.states.${value}`) }))]);
const columns = computed(() => [
  { accessorKey: 'number', header: t('huvela.recruiting.requisitions.fields.number') },
  { accessorKey: 'title', header: t('huvela.recruiting.requisitions.fields.title') },
  { accessorKey: 'unit', header: t('huvela.recruiting.requisitions.fields.unit') },
  { accessorKey: 'slots', header: t('huvela.recruiting.requisitions.fields.slots') },
  { accessorKey: 'state', header: t('huvela.recruiting.requisitions.fields.state') },
]);
const slotsText = (row: RequisitionSummary) => t('huvela.recruiting.requisitions.list.slots', { free: row.slots.free, live: row.slots.live });

async function created(result: RequisitionResult) {
  await navigateTo(`/huvela/recruiting/requisitions/${result.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-recruiting-requisitions"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-plus"
        :title="t('huvela.recruiting.nav.requisitions')"
        :description="t('huvela.recruiting.requisitions.list.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('huvela.recruiting.requisitions.list.search')"
          :aria-label="t('huvela.recruiting.requisitions.list.search')"
        />
        <USelect
          v-model="state"
          :items="stateItems"
          :aria-label="t('huvela.recruiting.requisitions.fields.state')"
        />
        <template #actions>
          <UButton
            v-if="canDraft"
            icon="i-lucide-plus"
            :label="t('huvela.recruiting.requisitions.list.add')"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="rows"
      :empty="{ icon: 'i-lucide-file-plus', title: t('huvela.recruiting.requisitions.list.empty_title'), description: t('huvela.recruiting.requisitions.list.empty_description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.recruiting.nav.requisitions')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.recruiting.nav.requisitions')"
            >
              <template #number-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/recruiting/requisitions/${row.original.id}`"
                  class="font-medium text-primary"
                >
                  {{ row.original.number }}
                </NuxtLink>
              </template>
              <template #title-cell="{ row }">
                <div class="flex flex-col">
                  <span>{{ row.original.title }}</span>
                  <span class="text-sm text-muted">{{ row.original.job.name ?? '—' }}</span>
                </div>
              </template>
              <template #unit-cell="{ row }">
                {{ row.original.unit.name ?? '—' }}
              </template>
              <template #slots-cell="{ row }">
                {{ slotsText(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    :color="stateColor(row.original.state)"
                    variant="subtle"
                    :label="t(`huvela.recruiting.requisitions.states.${row.original.state}`)"
                  />
                  <UBadge
                    v-if="row.original.frozen"
                    color="warning"
                    variant="outline"
                    :label="t('huvela.recruiting.requisitions.frozen')"
                  />
                  <UBadge
                    v-if="row.original.amendmentPending"
                    color="info"
                    variant="outline"
                    :label="t('huvela.recruiting.requisitions.amendment_pending')"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/recruiting/requisitions/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3"
            >
              <span class="font-medium text-highlighted">{{ row.number }} · {{ row.title }}</span>
              <span class="text-sm text-muted">{{ row.unit.name ?? '—' }} · {{ slotsText(row) }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.recruiting.requisitions.states.${row.state}`) }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <RequisitionForm
      v-model:open="formOpen"
      @saved="created"
    />
  </ImansPage>
</template>
