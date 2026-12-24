<script setup lang="ts">
/**
 * For me › Time › Hour bank (`/huvela/me/time/bank`): my posted balance and lots with their expiry,
 * reservations, the projection from the open period, and the history of movements.
 */
import { BankPosition, useMyHourBank } from '../../../../areas/worktime';
import { RequestForm, useMyTimeOff } from '../../../../areas/time-off';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';
import { computed, ref } from 'vue';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.worktime.breadcrumbs.my_bank' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.bank.mine';
const bank = useMyHourBank();
const timeOff = useMyTimeOff();
const open = ref(false);
const relationship = computed(() => timeOff.data?.relationships.find(item => item.relationshipId === bank.data?.bank?.relationshipId));
const compensatory = computed(() => relationship.value?.types.filter(type => type.category === 'compensatory') ?? []);
</script>

<template>
  <ImansPage
    id="huvela-me-time-bank"
    width="medium"
  >
    <HuvelaRegion
      :query="bank"
      :empty="{ icon: 'i-lucide-piggy-bank', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.linked"
          icon="i-lucide-piggy-bank"
          :title="t(`${KEY}.unlinked.title`)"
          :description="t(`${KEY}.unlinked.description`)"
        />
        <div
          v-else-if="data.bank"
          class="flex flex-col gap-4"
        >
          <BankPosition :bank="data.bank" />
          <UButton
            v-if="data.bank.availableSeconds > 0 && compensatory.length > 0"
            class="self-start"
            :label="t('huvela.time_off.handoffs.use_hours')"
            @click="open = true"
          />
          <RequestForm
            v-if="relationship && timeOff.data && compensatory.length"
            v-model:open="open"
            :types="compensatory"
            :today="timeOff.data.today"
            :relationship-id="relationship.relationshipId"
            :bank-available-seconds="data.bank.availableSeconds"
            @saved="timeOff.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
