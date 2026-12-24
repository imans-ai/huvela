<script setup lang="ts">
/**
 * The recurring part of the Person Record's Pay tab: the person's Recurring Pay Elements, their
 * Deduction Authorisations when the viewer's Grant carries `payroll_restricted`, and where their
 * pay goes, with the way for HR to ask for a new account on their behalf. Each part shows only what
 * the viewer's rule covers; a part it does not reach is empty.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import PaymentAccountsPanel from '../accounts/PaymentAccountsPanel.vue';
import { authorisationColor } from '../authorisations/types';
import { usePayRecordsOf } from './queries';
import RecurringElementsList from './RecurringElementsList.vue';

const props = defineProps<{ personId: string }>();

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const records = usePayRecordsOf(() => props.personId);
</script>

<template>
  <HuvelaRegion
    :query="records"
    :empty="{ icon: 'i-lucide-repeat', title: t('huvela.pay.recurring.records.empty_title'), description: t('huvela.pay.recurring.records.empty_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section
          v-if="data.recurring.length > 0"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader :title="t('huvela.pay.nav.recurring')" />
          <RecurringElementsList :rows="data.recurring" />
        </section>
        <section
          v-if="data.authorisations.length > 0"
          class="flex flex-col gap-4"
        >
          <ImansSectionHeader :title="t('huvela.pay.nav.authorisations')" />
          <ul class="flex flex-col gap-2">
            <li
              v-for="item in data.authorisations"
              :key="item.id"
              class="flex min-h-16 flex-wrap items-center gap-2 rounded-md border border-default p-3"
            >
              <span class="font-medium text-highlighted">{{ item.basis ? t(`huvela.pay.authorisations.bases.${item.basis}`) : '—' }}</span>
              <UBadge
                :label="item.state ? t(`huvela.pay.authorisations.states.${item.state}`) : '—'"
                :color="authorisationColor(item.state)"
                variant="subtle"
              />
              <span class="text-sm text-muted">{{ t('huvela.pay.authorisations.list.from', { date: format.date(item.validFrom) }) }}</span>
            </li>
          </ul>
        </section>
        <PaymentAccountsPanel
          :payment="data.payment"
          :person-id="personId"
          :can-request="session.can('huvela.pay.manage')"
          @saved="records.refresh()"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
