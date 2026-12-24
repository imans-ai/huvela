<script setup lang="ts">
/**
 * Where pay goes, per relationship: the account in force, masked, from its day; the requests asked
 * for, with their state; and the way to ask for a new account. A waiting request says that nothing
 * changes until someone else verifies and approves it. Used by "My pay" (the worker's own) and by
 * the Pay tab (HR on the worker's behalf).
 *
 * Phone: one card per relationship, rows of at least `min-h-16`, no table.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import PaymentAccountForm from './PaymentAccountForm.vue';
import { type PaymentView, requestColor } from './types';

const props = withDefaults(defineProps<{
  payment: PaymentView;
  /** The worker's own account; otherwise HR's view of `personId`. */
  own?: boolean;
  personId?: string | null;
  /** Whether the viewer may ask for a change. */
  canRequest?: boolean;
}>(), {
  own: false,
  personId: null,
  canRequest: false,
});
const emit = defineEmits<{ saved: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const formOpen = ref(false);

const pending = computed(() => props.payment.requests.some(item => item.state === 'pending'));
const requestsOf = (relationshipId: string) => props.payment.requests.filter(item => item.relationshipId === relationshipId).slice(0, 3);
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.pay.accounts.panel.title')"
      :description="own ? t('huvela.pay.accounts.panel.description_own') : t('huvela.pay.accounts.panel.description_hr')"
    >
      <template
        v-if="canRequest && payment.relationships.length > 0"
        #actions
      >
        <UButton
          :label="t('huvela.pay.accounts.panel.request')"
          icon="i-lucide-landmark"
          color="neutral"
          variant="outline"
          :disabled="pending"
          @click="formOpen = true"
        />
      </template>
    </ImansSectionHeader>
    <p
      v-if="payment.relationships.length === 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.pay.accounts.panel.none') }}
    </p>
    <ul class="flex flex-col gap-3">
      <li
        v-for="item in payment.relationships"
        :key="item.relationshipId"
        class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4"
      >
        <span class="font-medium text-highlighted">{{ item.legalEntityName }}</span>
        <span v-if="item.destination">
          {{ item.destination.masked ?? '—' }}
          <span
            v-if="item.destination.from"
            class="text-sm text-muted"
          > · {{ t('huvela.pay.accounts.panel.since', { date: format.date(item.destination.from) }) }}</span>
        </span>
        <span
          v-else
          class="text-sm text-muted"
        >{{ t('huvela.pay.accounts.panel.no_destination') }}</span>
        <div
          v-for="request in requestsOf(item.relationshipId)"
          :key="request.id"
          class="flex flex-wrap items-center gap-2 text-sm"
        >
          <UBadge
            :label="t(`huvela.pay.accounts.states.${request.state}`)"
            :color="requestColor(request.state)"
            variant="subtle"
          />
          <span>{{ request.masked ?? '—' }}</span>
          <span class="text-muted">{{ t('huvela.pay.accounts.panel.asked_on', { date: format.instant(request.requestedAt, { dateStyle: 'medium' }) }) }}</span>
        </div>
      </li>
    </ul>
    <UAlert
      v-if="pending"
      color="info"
      variant="subtle"
      icon="i-lucide-hourglass"
      :description="t('huvela.pay.accounts.panel.pending')"
    />
    <PaymentAccountForm
      v-model:open="formOpen"
      :relationships="payment.relationships"
      :own="own"
      :person-id="personId"
      @saved="emit('saved')"
    />
  </section>
</template>
