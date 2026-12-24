<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useAccess } from '../../../kernel/access';
import { ReportTeamPicker } from '../../../areas/safety';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.safety.nav.report' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const key = 'huvela.safetyOccurrences';
const route = useRoute();
const referralId = typeof route.query.referral === 'string' ? route.query.referral : null;
const instructions = referralId ? useHuvelaQuery<{ address: string | null; canConsent: boolean }>('/api/huvela/ui/safety/referral-instructions', { query: { id: referralId } }) : null;
const consent = useHuvelaCommand<{ id: string; consent: true }, { status: string }>('POST', '/api/huvela/ui/safety/occurrence-consent');
const consentSent = ref(false);
async function handOver() {
  if (!referralId) return;
  const result = await consent.run({ id: referralId, consent: true });
  consentSent.value = result?.status === 'handed_over';
  await instructions?.refresh();
}
const choices = ['hurt', 'near_miss', 'hazard', 'damage', 'commuting', 'work_refusal'];
const sites = useHuvelaQuery<{ id: string; name: string; address: string | null }[]>('/api/huvela/ui/safety/report-options');
const reports = useHuvelaQuery<{ id: string; state: string; account: string }[]>('/api/huvela/ui/safety/my-reports');
const establishmentId = ref<string>();
const reportedAs = ref<string>();
const account = ref('');
const access = useAccess();
const onBehalf = ref(false);
const relationshipId = ref<string>();
const unattributed = ref(false);
const eligible = computed(() => ['near_miss', 'hazard', 'work_refusal'].includes(reportedAs.value ?? ''));
const receipt = ref<string>();
const command = useHuvelaCommand<{ establishmentId: string; reportedAs: string; account: string; relationshipId?: string }, { id: string }>('POST', () => `/api/huvela/ui/safety/report${onBehalf.value ? '-on-behalf' : eligible.value && unattributed.value ? '-unattributed' : ''}`);

async function send() {
  if (!establishmentId.value || !reportedAs.value || !account.value.trim() || (onBehalf.value && !relationshipId.value)) return;
  const saved = await command.run({ establishmentId: establishmentId.value, reportedAs: reportedAs.value, account: account.value, ...(onBehalf.value ? { relationshipId: relationshipId.value } : {}) }, { idempotencyKey: crypto.randomUUID() });
  if (!saved) return;
  receipt.value = saved.id;
  account.value = '';
  unattributed.value = false;
  await reports.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-report"
    width="medium"
  >
    <HuvelaRegion
      v-if="instructions"
      :query="instructions"
    >
      <template #default="{ data }">
        <p>{{ t(`${key}.ethics`) }} {{ data.address }}</p>
        <UButton
          v-if="data.canConsent"
          :label="t(`${key}.consent`)"
          :loading="consent.pending"
          @click="handOver"
        />
        <p
          v-if="consentSent"
          role="status"
        >
          {{ t(`${key}.handedOver`) }}
        </p>
        <p
          v-if="consent.message"
          role="alert"
        >
          {{ consent.message }}
        </p>
      </template>
    </HuvelaRegion>
    <HuvelaRegion :query="sites">
      <template #default="{ data }">
        <form
          class="grid gap-4"
          @submit.prevent="send"
        >
          <UCheckbox
            v-if="access.mayOpen('huvela.team.use')"
            v-model="onBehalf"
            :label="t(`${key}.onBehalf`)"
            @update:model-value="unattributed = false"
          />
          <ReportTeamPicker
            v-if="onBehalf"
            v-model="relationshipId"
          />
          <UFormField :label="t(`${key}.choice`)">
            <USelect
              v-model="reportedAs"
              :items="choices.map(value => ({ value, label: t(`${key}.choices.${value}`) }))"
              class="w-full"
              @update:model-value="unattributed = false"
            />
          </UFormField>
          <UFormField :label="t(`${key}.site`)">
            <USelect
              v-model="establishmentId"
              :items="data.map(site => ({ value: site.id, label: site.name }))"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.account`)">
            <UTextarea
              v-model="account"
              :maxlength="8000"
              class="w-full"
            />
          </UFormField>
          <UCheckbox
            v-if="eligible && !onBehalf"
            v-model="unattributed"
            :label="t(`${key}.unattributed`)"
          />
          <p>{{ t(`${key}.ethics`) }} {{ data.find(site => site.id === establishmentId)?.address }}</p>
          <p
            v-if="command.message"
            role="alert"
          >
            {{ command.message }}
          </p>
          <UButton
            type="submit"
            :disabled="!establishmentId || !reportedAs || !account.trim() || (onBehalf && !relationshipId)"
            :loading="command.pending"
            :label="t(`${key}.send`)"
          />
          <p
            v-if="receipt"
            role="status"
          >
            {{ t(`${key}.receipt`, { id: receipt }) }}
          </p>
        </form>
      </template>
    </HuvelaRegion>
    <section class="flex flex-col gap-4">
      <ImansSectionHeader :title="t(`${key}.mine`)" />
      <HuvelaRegion :query="reports">
        <template #default="{ data }">
          <ul class="grid gap-4">
            <li
              v-for="row in data"
              :key="row.id"
            >
              <p>{{ t(`${key}.states.${row.state}`) }}</p>
              <p>{{ row.account }}</p>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
  </ImansPage>
</template>
