<script setup lang="ts">
/**
 * Time tracking › Hour bank (`/huvela/time/hour-bank`): balances and lots expiring soon in the
 * specialist's population, the plans, and a manual entry (with a reason; a second holder decides)
 * for a holder of `huvela.hour_bank.adjust`.
 */
import { reactive } from 'vue';
import { bankHours, useHourBankOverview, useHourBankPlans, usePostManualEntry } from '../../../areas/worktime';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.hour_bank' }],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const { mayUse } = useAccess();
const KEY = 'huvela.worktime.bank.page';
const overview = useHourBankOverview();
const plans = useHourBankPlans();
const manual = usePostManualEntry();
const entry = reactive({ relationshipId: '', kind: 'credit' as 'credit' | 'debit' | 'opening_balance', hours: 1 as number | undefined, earnedOn: '', expiresOn: '', reason: '', documentId: '' });
const kinds = (['credit', 'debit', 'opening_balance'] as const).map(value => ({ value, label: t(`huvela.worktime.bank.manual_kinds.${value}`) }));
const columns = [
  { accessorKey: 'name', header: t(`${KEY}.person`) },
  { accessorKey: 'balanceSeconds', header: t(`${KEY}.balance`) },
  { accessorKey: 'expiringSeconds', header: t(`${KEY}.expiring`) },
  { accessorKey: 'nextExpiry', header: t(`${KEY}.next_expiry`) },
];

async function onManual() {
  const done = await manual.run({
    relationshipId: entry.relationshipId,
    kind: entry.kind,
    seconds: Math.round((entry.hours ?? 0) * 3600),
    earnedOn: entry.earnedOn || null,
    expiresOn: entry.expiresOn || null,
    reason: entry.reason,
    documentId: entry.documentId || null,
  });
  toast.add(done
    ? { title: t(`${KEY}.manual_sent`), color: 'success', icon: 'i-lucide-check' }
    : { title: manual.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
}
</script>

<template>
  <ImansPage
    id="huvela-time-hour-bank"
    width="full"
  >
    <div class="flex flex-col gap-8">
      <HuvelaRegion
        :query="overview"
        :empty="{ icon: 'i-lucide-piggy-bank', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t(`${KEY}.caption`)"
          >
            <template #table>
              <UTable
                :data="data"
                :columns="columns"
                :caption="t(`${KEY}.caption`)"
              >
                <template #balanceSeconds-cell="{ row }">
                  {{ bankHours(row.original.balanceSeconds) }}
                </template>
                <template #expiringSeconds-cell="{ row }">
                  {{ bankHours(row.original.expiringSeconds) }}
                </template>
                <template #nextExpiry-cell="{ row }">
                  {{ row.original.nextExpiry ? format.date(row.original.nextExpiry) : '' }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-1">
                <span class="font-medium">{{ row.name ?? '' }}</span>
                <span class="text-sm">{{ t(`${KEY}.balance`) }}: {{ bankHours(row.balanceSeconds) }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.expiring`) }}: {{ bankHours(row.expiringSeconds) }}</span>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t(`${KEY}.plans`)" />
        <HuvelaRegion :query="plans">
          <template #default="{ data }">
            <ul
              role="list"
              class="flex flex-col gap-2 text-sm"
            >
              <li
                v-for="plan in data"
                :key="plan.id"
              >
                <span class="font-medium">{{ plan.name }}</span>
                <span
                  v-for="version in plan.versions"
                  :key="version.number"
                  class="block text-muted"
                >{{ t(`${KEY}.plan_version`, { number: version.number, from: format.date(version.effectiveFrom), modality: t(`huvela.worktime.bank.modalities.${version.modality}`), months: version.windowMonths }) }}</span>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
      <section
        v-if="mayUse('huvela.hour_bank.adjust')"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader :title="t(`${KEY}.manual`)" />
        <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-3">
          <UFormField
            name="relationshipId"
            :label="t(`${KEY}.fields.relationship`)"
            required
          >
            <UInput
              v-model="entry.relationshipId"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="kind"
            :label="t(`${KEY}.fields.kind`)"
          >
            <USelect
              v-model="entry.kind"
              :items="kinds"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="hours"
            :label="t(`${KEY}.fields.hours`)"
          >
            <UInputNumber
              v-model="entry.hours"
              :min="0"
              :step="0.25"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="earnedOn"
            :label="t(`${KEY}.fields.earned_on`)"
          >
            <UInput
              v-model="entry.earnedOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="expiresOn"
            :label="t(`${KEY}.fields.expires_on`)"
          >
            <UInput
              v-model="entry.expiresOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="documentId"
            :label="t(`${KEY}.fields.document`)"
            required
          >
            <UInput
              v-model="entry.documentId"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="reason"
            :label="t(`${KEY}.fields.reason`)"
            required
          >
            <UInput
              v-model="entry.reason"
              class="w-full"
            />
          </UFormField>
        </div>
        <UButton
          class="self-start"
          :label="t(`${KEY}.send_manual`)"
          color="primary"
          :loading="manual.pending"
          @click="onManual"
        />
      </section>
    </div>
  </ImansPage>
</template>
