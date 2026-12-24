<script setup lang="ts">
/**
 * Payment account requests (`/huvela/pay/accounts`): the requests waiting for a decision first,
 * those waiting for the viewer marked, then the latest decided ones. Each shows the account masked,
 * the day it would apply and who asked (the worker, or HR on their behalf). "Decide" asks for the
 * verification note to approve, or the reason to refuse; the worker and the requester can never
 * decide their own request (four eyes).
 *
 * Phone: one block per request (`HuvelaTable`), actions at the default size.
 */
import { type AccountRequestView, DecideAccountForm, requestColor, useAccountRequests } from '../../../areas/pay';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.accounts' }],
  permission: 'huvela.pay.decide_account',
});

const { t } = useI18n();
const format = useTimeFormat();
const state = ref<'pending' | 'decided'>('pending');
const requests = useAccountRequests(state);
const deciding = ref<AccountRequestView | null>(null);
const decideOpen = ref(false);

const stateItems = computed(() => [
  { value: 'pending' as const, label: t('huvela.pay.accounts.list.filter_pending') },
  { value: 'decided' as const, label: t('huvela.pay.accounts.list.filter_decided') },
]);

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.pay.accounts.list.person') },
  { id: 'account', header: t('huvela.pay.accounts.list.account') },
  { id: 'effective', header: t('huvela.pay.accounts.list.effective_from') },
  { id: 'asked', header: t('huvela.pay.accounts.list.asked') },
  { id: 'state', header: t('huvela.pay.accounts.list.state') },
  { id: 'actions', header: blankTableHeader },
]);

const asked = (row: AccountRequestView) => (row.onBehalf ? t('huvela.pay.accounts.list.on_behalf') : t('huvela.pay.accounts.list.by_worker'));

function decide(row: AccountRequestView) {
  deciding.value = row;
  decideOpen.value = true;
}

const empty = computed(() => (state.value === 'pending'
  ? { icon: 'i-lucide-landmark', title: t('huvela.pay.accounts.list.empty_pending_title'), description: t('huvela.pay.accounts.list.empty_pending_description') }
  : { icon: 'i-lucide-landmark', title: t('huvela.pay.accounts.list.empty_decided_title'), description: t('huvela.pay.accounts.list.empty_decided_description') }));
</script>

<template>
  <ImansPage
    id="huvela-pay-accounts"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-landmark"
        :title="t('huvela.pay.nav.accounts')"
        :description="t('huvela.pay.accounts.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="state"
            :items="stateItems"
            :aria-label="t('huvela.pay.accounts.list.filter')"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="requests"
      :empty="empty"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.pay.nav.accounts')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.pay.nav.accounts')"
            >
              <template #personName-cell="{ row }">
                <span class="font-medium text-highlighted">{{ row.original.personName ?? '—' }}</span>
                <span
                  v-if="row.original.waitingForYou"
                  class="block text-sm text-muted"
                >{{ t('huvela.pay.accounts.list.waiting_for_you') }}</span>
              </template>
              <template #account-cell="{ row }">
                {{ row.original.masked ?? '—' }}
              </template>
              <template #effective-cell="{ row }">
                {{ format.date(row.original.effectiveFrom) }}
              </template>
              <template #asked-cell="{ row }">
                {{ asked(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="t(`huvela.pay.accounts.states.${row.original.state}`)"
                  :color="requestColor(row.original.state)"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="row.original.waitingForYou"
                  class="flex justify-end"
                >
                  <UButton
                    :label="t('huvela.pay.accounts.decide.open')"
                    :aria-label="t('huvela.pay.accounts.decide.open_named', { name: row.original.personName ?? '' })"
                    color="primary"
                    @click="decide(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <span class="font-medium text-highlighted">{{ row.personName ?? '—' }}</span>
              <span>{{ row.masked ?? '—' }}</span>
              <span class="text-sm text-muted">{{ format.date(row.effectiveFrom) }} · {{ asked(row) }}</span>
              <UBadge
                class="self-start"
                :label="t(`huvela.pay.accounts.states.${row.state}`)"
                :color="requestColor(row.state)"
                variant="subtle"
              />
              <UButton
                v-if="row.waitingForYou"
                class="self-start"
                :label="t('huvela.pay.accounts.decide.open')"
                :aria-label="t('huvela.pay.accounts.decide.open_named', { name: row.personName ?? '' })"
                color="primary"
                @click="decide(row)"
              />
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <DecideAccountForm
      v-model:open="decideOpen"
      :request="deciding"
      @saved="requests.refresh()"
    />
  </ImansPage>
</template>
