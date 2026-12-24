<script setup lang="ts">
/**
 * Pay-review Requests (`/huvela/compensation/requests`): managers ask compensation to review a
 * report's pay with a reason and a justification, never an amount. Open requests first;
 * compensation turns one into an Off-cycle Pay Change draft (then finished on the pay changes page)
 * or declines it with a note. The justification is planning data: a viewer whose rule lacks
 * `compensation_planning` sees the row without it.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import ConvertRequestForm from './ConvertRequestForm.vue';
import type { PayReviewRequestView, RequestState } from './model';
import { useReviewRequests } from './queries';
import ReasonForm from './ReasonForm.vue';

const { t, locale } = useI18n();
const filter = ref<'open' | 'all'>('open');
const tabs = computed(() => [
  { value: 'open', label: t('huvela.compensation.reviews.requests.filter_open') },
  { value: 'all', label: t('huvela.compensation.reviews.requests.filter_all') },
]);
const requests = useReviewRequests(() => (filter.value === 'open' ? (['requested'] as RequestState[]) : []));
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeZone: 'UTC' }));
const formatDate = (date: string | null) => (date ? dateFormat.value.format(new Date(`${date}T00:00:00Z`)) : '—');

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.compensation.reviews.worksheet.person') },
  { id: 'reason', header: t('huvela.compensation.reviews.requests.reason') },
  { id: 'desired', header: t('huvela.compensation.reviews.requests.desired') },
  { id: 'state', header: t('huvela.compensation.reviews.requests.state') },
  { id: 'actions', header: '' },
]);

const acting = ref<PayReviewRequestView | null>(null);
const convertOpen = ref(false);
const declineOpen = ref(false);
function convert(request: PayReviewRequestView) {
  acting.value = request;
  convertOpen.value = true;
}
function decline(request: PayReviewRequestView) {
  acting.value = request;
  declineOpen.value = true;
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansToolbar>
      <template #filters>
        <UTabs
          v-model="filter"
          :items="tabs"
          :content="false"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="requests"
      :empty="{ icon: 'i-lucide-message-square-plus', title: t('huvela.compensation.reviews.requests.empty.title'), description: t('huvela.compensation.reviews.requests.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.compensation.nav.requests')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.compensation.nav.requests')"
            >
              <template #reason-cell="{ row }">
                <div class="flex flex-col">
                  <span>{{ t(`huvela.compensation.reviews.request_reasons.${row.original.reasonCode}`) }}</span>
                  <span class="text-xs text-muted">{{ row.original.justification ?? t('huvela.compensation.reviews.hidden') }}</span>
                </div>
              </template>
              <template #desired-cell="{ row }">
                {{ formatDate(row.original.desiredDate) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.compensation.reviews.request_states.${row.original.state}`)"
                  :color="row.original.state === 'requested' ? 'info' : 'neutral'"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="row.original.state === 'requested'"
                  class="flex justify-end gap-2"
                >
                  <UButton
                    :label="t('huvela.compensation.reviews.requests.convert')"
                    @click="convert(row.original)"
                  />
                  <UButton
                    :label="t('huvela.compensation.reviews.requests.decline')"
                    color="neutral"
                    variant="outline"
                    @click="decline(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex min-h-16 flex-col gap-2">
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-muted">{{ t(`huvela.compensation.reviews.request_reasons.${row.reasonCode}`) }} · {{ t(`huvela.compensation.reviews.request_states.${row.state}`) }}</span>
              <div
                v-if="row.state === 'requested'"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  :label="t('huvela.compensation.reviews.requests.convert')"
                  @click="convert(row)"
                />
                <UButton
                  :label="t('huvela.compensation.reviews.requests.decline')"
                  color="neutral"
                  variant="outline"
                  @click="decline(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <ConvertRequestForm
      v-if="acting"
      v-model:open="convertOpen"
      :request="acting"
      @saved="requests.refresh()"
    />
    <ReasonForm
      v-if="acting"
      v-model:open="declineOpen"
      :title="t('huvela.compensation.reviews.requests.decline_title', { name: acting.name })"
      :submit-label="t('huvela.compensation.reviews.requests.decline')"
      :path="`/api/huvela/ui/compensation/pay-review-requests/${acting.id}/decide`"
      :body="{ decision: 'decline' }"
      field="note"
      :expected-version="acting.version"
      @saved="requests.refresh()"
    />
  </div>
</template>
