<script setup lang="ts">
/**
 * Governance → Ethics channel → one Ethics Referral, for the channel's handlers only: where it came
 * from, the referring area's record when there is one, the text, and whether the reporter consented
 * to share their identity (kept apart, never shown here). A handler takes it up into the channel's
 * own procedure, once, after confirming.
 */
import { type EthicsReferral, useEthicsReferral } from '../../../../areas/governance';
import { HuvelaRegion, useHuvelaCommand } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' },
    { labelKey: 'huvela.governance.nav.ethics', to: '/huvela/governance/ethics' },
    { labelKey: 'huvela.governance.ethics.detail.breadcrumb' },
  ],
  permission: 'huvela.ethics.handle',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const id = computed(() => String(route.params.id));
const referral = useEthicsReferral(id);
const takingUp = useHuvelaCommand<Record<string, never>, EthicsReferral>('POST', () => `/api/huvela/ui/governance/ethics/referrals/${id.value}/take-up`);

async function takeUp(row: EthicsReferral) {
  const confirmed = await confirm({
    title: t('huvela.governance.ethics.take_up.title', { protocol: row.protocol }),
    description: t('huvela.governance.ethics.take_up.description'),
    confirmLabel: t('huvela.governance.ethics.take_up.confirm'),
  });
  if (!confirmed) return;
  const done = await takingUp.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: takingUp.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.governance.ethics.take_up.done'), color: 'success', icon: 'i-lucide-check' });
  await referral.refresh();
}

const notFound = computed(() => ({
  icon: 'i-lucide-message-square-warning',
  title: t('huvela.governance.ethics.detail.not_found.title'),
  description: t('huvela.governance.ethics.detail.not_found.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-ethics-referral"
    width="medium"
  >
    <HuvelaRegion
      :query="referral"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-message-square-warning"
            :title="t('huvela.governance.ethics.detail.title', { protocol: data.protocol })"
            :description="t('huvela.governance.ethics.detail.subtitle', { source: t(`huvela.governance.ethics.sources.${data.sourceArea}`), state: t(`huvela.governance.ethics.states.${data.state}`) })"
          />
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.ethics.detail.where')"
              :level="2"
            >
              <template
                v-if="data.state === 'received'"
                #actions
              >
                <UButton
                  :label="t('huvela.governance.ethics.take_up.action')"
                  icon="i-lucide-circle-check"
                  color="primary"
                  :loading="takingUp.pending"
                  @click="takeUp(data)"
                />
              </template>
            </ImansSectionHeader>
            <dl class="grid grid-cols-1 gap-4 @md:grid-cols-2">
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.fields.received_at') }}
                </dt>
                <dd>{{ format.instant(data.receivedAt) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.fields.source') }}
                </dt>
                <dd>{{ t(`huvela.governance.ethics.sources.${data.sourceArea}`) }}</dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.fields.record') }}
                </dt>
                <dd v-if="data.sourceRecord">
                  {{ t('huvela.governance.ethics.detail.record_kept') }}
                  <span class="block text-sm text-muted">{{ data.sourceRecord.kind }} · {{ data.sourceRecord.id }}</span>
                </dd>
                <dd v-else>
                  {{ t('huvela.governance.ethics.detail.no_record') }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.fields.reporter') }}
                </dt>
                <dd>{{ data.reporterShared ? t('huvela.governance.ethics.detail.reporter_shared') : t('huvela.governance.ethics.detail.reporter_not_shared') }}</dd>
              </div>
              <div
                v-if="data.takenUpAt"
                class="@md:col-span-2"
              >
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.fields.taken_up') }}
                </dt>
                <dd>{{ t('huvela.governance.ethics.detail.taken_up_by', { date: format.instant(data.takenUpAt), name: data.takenUpByName ?? '—' }) }}</dd>
              </div>
            </dl>
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.governance.ethics.fields.text')"
              :level="2"
            />
            <p
              v-if="data.text"
              class="whitespace-pre-line"
            >
              {{ data.text }}
            </p>
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.ethics.detail.no_text') }}
            </p>
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
