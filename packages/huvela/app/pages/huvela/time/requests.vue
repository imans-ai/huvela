<script setup lang="ts">
/**
 * Time tracking › Requests (`/huvela/time/requests`): every Treatment Request, Declared Time and
 * Contest in the specialist's population, open, closed or all, with who each is about, who asked
 * and the decision or answer recorded. A holder of `huvela.time.treat` answers an open Contest in
 * writing here, never one about what they authored (the server refuses it). Decisions on requests
 * are made in the Inbox, where the approvals kernel routes them.
 */
import { ref } from 'vue';
import { TreatmentList, useTreatmentRequests } from '../../../areas/worktime';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.requests' }],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.treatment.all';
const state = ref<'open' | 'closed' | 'all'>('open');
const requests = useTreatmentRequests(state);
const states = [
  { value: 'open' as const, label: t(`${KEY}.filters.open`) },
  { value: 'closed' as const, label: t(`${KEY}.filters.closed`) },
  { value: 'all' as const, label: t(`${KEY}.filters.all`) },
];
</script>

<template>
  <ImansPage
    id="huvela-time-requests"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="state"
            :items="states"
            :aria-label="t(`${KEY}.filters.label`)"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="requests"
      :empty="{ icon: 'i-lucide-clipboard-list', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <TreatmentList
          :lists="data"
          lens="time"
          @changed="requests.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
