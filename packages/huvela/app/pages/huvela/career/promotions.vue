<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
/**
 * Promotion Nominations and conditions (`/huvela/career/promotions`).
 */
definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.career.nav.overview', to: '/huvela/career' }, { labelKey: 'huvela.career.nav.promotions' }],
  permission: 'huvela.career.view',
});

const { t, locale } = useI18n();
interface Nomination { id: string; state: string; date?: string; justification?: string; version?: number; canCommunicate: boolean; pay: { amount: string; currency: string; payUnit: string } | null }
function proposedPay(pay: NonNullable<Nomination['pay']>) {
  const amount = new Intl.NumberFormat(locale.value, { style: 'currency', currency: pay.currency }).format(Number(pay.amount));
  return t(`huvela.pay.base.per_unit.${pay.payUnit}`, { amount });
}
const query = useHuvelaQuery<Nomination[]>('/api/huvela/ui/career/nominations', { isEmpty: rows => !rows.length });
const command = useHuvelaCommand<{ nominationId: string }, unknown>('POST', '/api/huvela/ui/career/communicate-nomination');
async function communicate(row: Nomination) {
  if (await command.run({ nominationId: row.id }, { expectedVersion: row.version })) await query.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-career-promotions"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-arrow-up-right', title: t('huvela.career_promotions.empty') }"
    >
      <template #default="{ data }">
        <ImansFormError
          v-if="command.message"
          :message="command.message"
        />
        <ul class="space-y-3">
          <li
            v-for="row in data"
            :key="row.id"
            class="rounded-lg border border-default p-4"
          >
            <h2>{{ t(`huvela.career_promotions.state.${row.state}`) }}</h2>
            <p v-if="row.date">
              {{ row.date }}
            </p>
            <p v-if="row.justification">
              {{ row.justification }}
            </p>
            <dl
              v-if="row.pay"
              class="my-2"
            >
              <dt class="text-sm text-muted">
                {{ t('huvela.career_promotions_pay.proposed') }}
              </dt>
              <dd>{{ proposedPay(row.pay) }}</dd>
            </dl>
            <UButton
              v-if="row.canCommunicate"
              :label="t('huvela.career_promotions.communicate')"
              :loading="command.pending"
              @click="communicate(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
