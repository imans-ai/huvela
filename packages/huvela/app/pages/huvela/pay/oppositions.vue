<script setup lang="ts">
/**
 * Opposition Records (`/huvela/pay/oppositions`): who opposed a collective clause's contribution,
 * when it was received and how, and whether it was withdrawn later. Who opposes is `protected`;
 * this page is for a viewer whose rule covers it. "Record an opposition" takes one step and no
 * approval; it stops the clause's deductions from the day it was received.
 *
 * Phone: one block per record (`HuvelaTable`), actions at the default size.
 */
import { OppositionForm, type OppositionView, useOppositions } from '../../../areas/pay';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.oppositions' }],
  permission: 'huvela.protected.read',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const oppositions = useOppositions();
const manage = computed(() => session.can('huvela.pay.manage'));
const recordOpen = ref(false);
const withdrawing = ref<OppositionView | null>(null);
const withdrawOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.pay.authorisations.list.person') },
  { id: 'received', header: t('huvela.pay.authorisations.opposition.received_on') },
  { id: 'channel', header: t('huvela.pay.authorisations.opposition.channel') },
  { id: 'state', header: t('huvela.pay.authorisations.list.state') },
  ...(manage.value ? [{ id: 'actions', header: blankTableHeader }] : []),
]);

const received = (row: OppositionView) => (row.receivedOn ? format.date(row.receivedOn) : '—');
const channel = (row: OppositionView) => (row.channel ? t(`huvela.pay.authorisations.channels.${row.channel}`) : '—');
const state = (row: OppositionView) => (row.withdrawnOn
  ? t('huvela.pay.authorisations.opposition.withdrawn_on', { date: format.date(row.withdrawnOn) })
  : t('huvela.pay.authorisations.opposition.in_force'));

function withdraw(row: OppositionView) {
  withdrawing.value = row;
  withdrawOpen.value = true;
}

const empty = computed(() => ({ icon: 'i-lucide-hand', title: t('huvela.pay.authorisations.opposition.empty_title'), description: t('huvela.pay.authorisations.opposition.empty_description') }));
</script>

<template>
  <ImansPage
    id="huvela-pay-oppositions"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-hand"
        :title="t('huvela.pay.nav.oppositions')"
        :description="t('huvela.pay.authorisations.opposition.list_intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="manage"
            :label="t('huvela.pay.authorisations.opposition.open')"
            icon="i-lucide-plus"
            color="primary"
            @click="recordOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="oppositions"
      :empty="empty"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.pay.nav.oppositions')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.pay.nav.oppositions')"
            >
              <template #personName-cell="{ row }">
                {{ row.original.personName ?? '—' }}
              </template>
              <template #received-cell="{ row }">
                {{ received(row.original) }}
              </template>
              <template #channel-cell="{ row }">
                {{ channel(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="state(row.original)"
                  :color="row.original.withdrawnOn ? 'neutral' : 'warning'"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="!row.original.withdrawnOn"
                  class="flex justify-end"
                >
                  <UButton
                    :label="t('huvela.pay.authorisations.opposition.withdraw_open')"
                    :aria-label="t('huvela.pay.authorisations.opposition.withdraw_named', { name: row.original.personName ?? '' })"
                    color="neutral"
                    variant="outline"
                    @click="withdraw(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <span class="font-medium text-highlighted">{{ row.personName ?? '—' }}</span>
              <span class="text-sm text-muted">{{ received(row) }} · {{ channel(row) }}</span>
              <UBadge
                class="self-start"
                :label="state(row)"
                :color="row.withdrawnOn ? 'neutral' : 'warning'"
                variant="subtle"
              />
              <UButton
                v-if="manage && !row.withdrawnOn"
                class="self-start"
                :label="t('huvela.pay.authorisations.opposition.withdraw_open')"
                :aria-label="t('huvela.pay.authorisations.opposition.withdraw_named', { name: row.personName ?? '' })"
                color="neutral"
                variant="outline"
                @click="withdraw(row)"
              />
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <OppositionForm
      v-model:open="recordOpen"
      mode="record"
      @saved="oppositions.refresh()"
    />
    <OppositionForm
      v-model:open="withdrawOpen"
      mode="withdraw"
      :opposition="withdrawing"
      @saved="oppositions.refresh()"
    />
  </ImansPage>
</template>
