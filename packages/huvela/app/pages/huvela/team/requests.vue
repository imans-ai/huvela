<script setup lang="ts">
/**
 * The Movements I started and their state (`/huvela/team/requests`): a manager's job changes,
 * transfers and reporting changes for their reports (and HR's own requests). A draft or a stale
 * Movement opens in the form to be revised and sent; one that is not applied may be withdrawn.
 * Phone-first: one block per request below `@3xl`.
 */
import { computed, ref } from 'vue';
import {
  MovementActionForm, type MovementDetail, MovementForm, type MovementFormMode, type MovementListItem, MovementTable, useMyMovementRequests,
} from '../../../areas/people';
import { HuvelaRegion, useScreensFetch } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.people.nav.my_requests' }],
  permission: 'huvela.movements.request',
});

const { t } = useI18n();
const fetcher = useScreensFetch();
const requests = useMyMovementRequests();

const formOpen = ref(false);
const formMode = ref<MovementFormMode | null>(null);
const actionOpen = ref(false);
const selected = ref<MovementListItem | null>(null);

async function revise(row: MovementListItem) {
  // The form revises from the Movement's own detail (its values and findings); "My requests" lists summaries.
  const detail = await fetcher(`/api/huvela/ui/people/movements/${row.id}`).then(response => response as MovementDetail).catch(() => null);
  formMode.value = detail ? { kind: 'revise', movement: detail } : { kind: 'new', relationshipId: row.relationshipId };
  formOpen.value = true;
}

function withdraw(row: MovementListItem) {
  selected.value = row;
  actionOpen.value = true;
}

const empty = computed(() => ({
  icon: 'i-lucide-send',
  title: t('huvela.people.movements_engine.requests.empty_title'),
  description: t('huvela.people.movements_engine.requests.empty_description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-team-requests"
    width="medium"
    :title="t('huvela.people.movements_engine.requests.title')"
    :description="t('huvela.people.movements_engine.requests.description')"
  >
    <HuvelaRegion
      :query="requests"
      :empty="empty"
    >
      <template #default="{ data }">
        <MovementTable
          :items="data.items"
          :caption="t('huvela.people.movements_engine.requests.title')"
          :linked="false"
        >
          <template #actions="{ row }">
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="row.state === 'draft' || row.state === 'stale'"
                :label="t('huvela.people.movements_engine.requests.revise')"
                color="neutral"
                variant="outline"
                @click="revise(row)"
              />
              <UButton
                v-if="row.state === 'draft' || row.state === 'stale' || row.state === 'pending'"
                :label="t('huvela.people.movements_engine.actions.withdraw_title')"
                color="neutral"
                variant="ghost"
                @click="withdraw(row)"
              />
            </div>
          </template>
        </MovementTable>
      </template>
    </HuvelaRegion>
    <MovementForm
      v-if="formMode"
      v-model:open="formOpen"
      :mode="formMode"
      @saved="requests.refresh()"
    />
    <MovementActionForm
      v-model:open="actionOpen"
      :movement="selected"
      action="withdraw"
      @saved="requests.refresh()"
    />
  </ImansPage>
</template>
