<script setup lang="ts">
/**
 * For me › My pay (`/huvela/me/pay`): the signed-in person's own base pay for each of their
 * relationships, with what is scheduled and every earlier value, under the self rule only. Below
 * it: their recurring elements, the deductions they authorised or that a decision imposes (never a
 * Payee's account), where their pay goes with the way to ask for a new account (decided by someone
 * else), and their oppositions to a union contribution. Phone-first: one card per relationship, no
 * table. A user linked to no Person is told so.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { PayHistory, PaymentAccountsPanel, RecurringElementsList, authorisationColor, myPaySections, useMyPay, useMyPayRecords } from '../../../areas/pay';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.pay.nav.my_pay' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const pay = useMyPay();
const records = useMyPayRecords();
const sections = computed(() => myPaySections().filter(section => section.permissions.every(permission => session.can(permission))));
</script>

<template>
  <ImansPage
    id="huvela-me-pay"
    width="medium"
  >
    <div class="flex flex-col gap-8">
      <component
        :is="section.component"
        v-for="section in sections"
        :key="section.id"
      />
      <HuvelaRegion
        :query="pay"
        :empty="{
          icon: 'i-lucide-wallet',
          title: pay.data && !pay.data.linked ? t('huvela.pay.base.mine.unlinked_title') : t('huvela.pay.base.mine.empty_title'),
          description: pay.data && !pay.data.linked ? t('huvela.pay.base.mine.unlinked_description') : t('huvela.pay.base.mine.empty_description'),
        }"
      >
        <template #default="{ data }">
          <PayHistory
            :relationships="data.relationships"
            :hidden="data.hidden"
          />
        </template>
      </HuvelaRegion>
      <HuvelaRegion :query="records">
        <template #default="{ data }">
          <div
            v-if="data.linked"
            class="flex flex-col gap-8"
          >
            <section
              v-if="data.recurring.length > 0"
              class="flex flex-col gap-4"
            >
              <ImansSectionHeader
                :title="t('huvela.pay.recurring.mine.title')"
                :description="t('huvela.pay.recurring.mine.description')"
              />
              <RecurringElementsList :rows="data.recurring" />
            </section>
            <section
              v-if="data.authorisations.length > 0"
              class="flex flex-col gap-4"
            >
              <ImansSectionHeader
                :title="t('huvela.pay.authorisations.mine.title')"
                :description="t('huvela.pay.authorisations.mine.description')"
              />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="item in data.authorisations"
                  :key="item.id"
                  class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-3"
                >
                  <span class="font-medium text-highlighted">{{ item.basis ? t(`huvela.pay.authorisations.bases.${item.basis}`) : '—' }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.pay.authorisations.list.from', { date: format.date(item.validFrom) }) }}</span>
                  <span
                    v-if="item.payee?.name"
                    class="text-sm"
                  >{{ t('huvela.pay.authorisations.mine.paid_to', { name: item.payee.name }) }}</span>
                  <UBadge
                    class="self-start"
                    :label="item.state ? t(`huvela.pay.authorisations.states.${item.state}`) : '—'"
                    :color="authorisationColor(item.state)"
                    variant="subtle"
                  />
                </li>
              </ul>
            </section>
            <PaymentAccountsPanel
              :payment="data.payment"
              own
              :can-request="session.can('huvela.pay.request_account')"
              @saved="records.refresh()"
            />
            <section
              v-if="data.oppositions.length > 0"
              class="flex flex-col gap-4"
            >
              <ImansSectionHeader :title="t('huvela.pay.authorisations.mine.oppositions')" />
              <ul class="flex flex-col gap-2">
                <li
                  v-for="item in data.oppositions"
                  :key="item.id"
                  class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-3"
                >
                  <span>{{ item.receivedOn ? t('huvela.pay.authorisations.mine.opposed_on', { date: format.date(item.receivedOn) }) : '—' }}</span>
                  <span
                    v-if="item.withdrawnOn"
                    class="text-sm text-muted"
                  >{{ t('huvela.pay.authorisations.opposition.withdrawn_on', { date: format.date(item.withdrawnOn) }) }}</span>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
