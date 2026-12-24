<script setup lang="ts">
/**
 * Openings (`/huvela/recruiting/openings`): the Openings inside the viewer's Grants and those whose
 * hiring team they are on, with their state, requisition, Slots, lead recruiter and age. A
 * confidential Opening appears only to its team and to a Grant for confidential Openings. A
 * recruiter opens one from an authorised requisition.
 */
import { computed, ref } from 'vue';
import { OPENING_STATES, OpeningForm, type OpeningResult, type OpeningSummary, openingStateColor, useOpenings } from '../../../../areas/recruiting';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.openings' }],
  permission: 'huvela.recruiting.view',
});

const { t } = useI18n();
const session = useImansSession();
const canOpen = computed(() => session.can('huvela.recruiting.manage'));
const search = ref('');
const state = ref('all');
const filters = computed(() => ({ search: search.value.trim() || undefined, state: state.value === 'all' ? undefined : state.value }));
const rows = useOpenings(filters);
const formOpen = ref(false);

const stateItems = computed(() => [{ value: 'all', label: t('huvela.recruiting.openings.list.all_states') }, ...OPENING_STATES.map(value => ({ value, label: t(`huvela.recruiting.openings.states.${value}`) }))]);
const columns = computed(() => [
  { accessorKey: 'number', header: t('huvela.recruiting.openings.fields.number') },
  { accessorKey: 'title', header: t('huvela.recruiting.openings.fields.title') },
  { accessorKey: 'unit', header: t('huvela.recruiting.openings.fields.unit') },
  { accessorKey: 'slots', header: t('huvela.recruiting.openings.fields.slots') },
  { accessorKey: 'lead', header: t('huvela.recruiting.openings.fields.lead') },
  { accessorKey: 'state', header: t('huvela.recruiting.openings.fields.state') },
]);
const slotsText = (row: OpeningSummary) => (row.requisition.slots.filled
  ? t('huvela.recruiting.openings.list.filled')
  : t('huvela.recruiting.openings.list.slots', { free: row.requisition.slots.free, live: row.requisition.slots.live }));

async function created(result: OpeningResult) {
  await navigateTo(`/huvela/recruiting/openings/${result.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-recruiting-openings"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-briefcase"
        :title="t('huvela.recruiting.nav.openings')"
        :description="t('huvela.recruiting.openings.list.description')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="t('huvela.recruiting.openings.list.search')"
          :aria-label="t('huvela.recruiting.openings.list.search')"
        />
        <USelect
          v-model="state"
          :items="stateItems"
          :aria-label="t('huvela.recruiting.openings.fields.state')"
        />
        <template #actions>
          <UButton
            v-if="canOpen"
            icon="i-lucide-plus"
            :label="t('huvela.recruiting.openings.list.add')"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="rows"
      :empty="{ icon: 'i-lucide-briefcase', title: t('huvela.recruiting.openings.list.empty_title'), description: t('huvela.recruiting.openings.list.empty_description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.recruiting.nav.openings')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.recruiting.nav.openings')"
            >
              <template #number-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/recruiting/openings/${row.original.id}`"
                  class="font-medium text-primary"
                >
                  {{ row.original.number }}
                </NuxtLink>
              </template>
              <template #title-cell="{ row }">
                <span class="flex items-center gap-2">
                  {{ row.original.title }}
                  <UBadge
                    v-if="row.original.confidential"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-lock"
                    :label="t('huvela.recruiting.openings.confidential')"
                  />
                </span>
              </template>
              <template #unit-cell="{ row }">
                {{ row.original.unit.name ?? '—' }}
              </template>
              <template #slots-cell="{ row }">
                {{ slotsText(row.original) }}
              </template>
              <template #lead-cell="{ row }">
                {{ row.original.lead?.name ?? '—' }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :color="openingStateColor(row.original.state)"
                  variant="subtle"
                  :label="t(`huvela.recruiting.openings.states.${row.original.state}`)"
                />
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/recruiting/openings/${row.id}`"
              class="flex min-h-16 flex-col gap-1 py-3"
            >
              <span class="font-medium text-highlighted">{{ row.number }} · {{ row.title }}</span>
              <span class="text-sm text-muted">{{ row.unit.name ?? '—' }} · {{ slotsText(row) }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.recruiting.openings.states.${row.state}`) }}{{ row.confidential ? ` · ${t('huvela.recruiting.openings.confidential')}` : '' }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <OpeningForm
      v-model:open="formOpen"
      @saved="created"
    />
  </ImansPage>
</template>
