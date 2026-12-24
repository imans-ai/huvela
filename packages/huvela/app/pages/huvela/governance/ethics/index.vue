<script setup lang="ts">
/**
 * Governance → Ethics channel, for its handlers only: the channel itself (where a person reports,
 * and whether it is receiving referrals) and the worklist of the Ethics Referrals other areas made,
 * those not yet taken up first. A row shows where the referral came from and what it carries, never
 * its text; the text opens on the referral's page. A reporter who consented is kept apart and never
 * shown here.
 */
import { EthicsChannelForm, type EthicsReferralRow, useEthicsChannel, useEthicsReferrals } from '../../../../areas/governance';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.ethics' }],
  permission: 'huvela.ethics.handle',
});

const { t } = useI18n();
const format = useTimeFormat();
const channel = useEthicsChannel();
const referrals = useEthicsReferrals();
const formOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'protocol', header: t('huvela.governance.fields.protocol') },
  { accessorKey: 'receivedAt', header: t('huvela.governance.ethics.fields.received_at') },
  { accessorKey: 'sourceArea', header: t('huvela.governance.ethics.fields.source') },
  { id: 'carries', header: t('huvela.governance.ethics.fields.carries') },
  { accessorKey: 'state', header: t('huvela.governance.fields.state') },
]);

const pageOf = (row: EthicsReferralRow) => `/huvela/governance/ethics/${row.id}`;

function carries(row: EthicsReferralRow): string[] {
  const items: string[] = [];
  if (row.hasRecord) items.push(t('huvela.governance.ethics.carries.record'));
  if (row.hasText) items.push(t('huvela.governance.ethics.carries.text'));
  items.push(row.reporterShared ? t('huvela.governance.ethics.carries.reporter_shared') : t('huvela.governance.ethics.carries.reporter_not_shared'));
  return items;
}

const empty = computed(() => ({
  icon: 'i-lucide-message-square-warning',
  title: t('huvela.governance.ethics.empty.title'),
  description: t('huvela.governance.ethics.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-ethics"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-message-square-warning"
        :title="t('huvela.governance.nav.ethics')"
        :description="t('huvela.governance.ethics.intro')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <UCard>
        <ImansSectionHeader
          :title="t('huvela.governance.ethics.channel.heading')"
          :level="2"
        >
          <template #actions>
            <UButton
              :label="channel.data ? t('huvela.governance.ethics.channel.change') : t('huvela.governance.ethics.channel.configure')"
              icon="i-lucide-settings-2"
              color="neutral"
              variant="outline"
              :disabled="channel.status !== 'ready'"
              @click="formOpen = true"
            />
          </template>
        </ImansSectionHeader>
        <HuvelaRegion :query="channel">
          <template #default="{ data }">
            <p
              v-if="!data"
              class="text-sm text-muted"
            >
              {{ t('huvela.governance.ethics.channel.not_configured') }}
            </p>
            <dl
              v-else
              class="grid grid-cols-1 gap-4 @md:grid-cols-2"
            >
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.channel.address') }}
                </dt>
                <dd class="break-words">
                  {{ data.address }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.governance.ethics.channel.state') }}
                </dt>
                <dd>
                  <UBadge
                    :label="data.receiving ? t('huvela.governance.ethics.channel.receiving_on') : t('huvela.governance.ethics.channel.receiving_off')"
                    :icon="data.receiving ? 'i-lucide-inbox' : 'i-lucide-pause'"
                    :color="data.receiving ? 'success' : 'warning'"
                    variant="subtle"
                  />
                </dd>
              </div>
              <div class="@md:col-span-2 text-sm text-muted">
                {{ t('huvela.governance.ethics.channel.updated', { date: format.instant(data.updatedAt), name: data.updatedByName ?? '—' }) }}
              </div>
            </dl>
          </template>
        </HuvelaRegion>
      </UCard>
      <section class="flex flex-col gap-4">
        <ImansSectionHeader
          :title="t('huvela.governance.ethics.worklist.heading')"
          :description="t('huvela.governance.ethics.worklist.description')"
          :level="2"
        />
        <HuvelaRegion
          :query="referrals"
          :empty="empty"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data"
              :caption="t('huvela.governance.ethics.worklist.heading')"
            >
              <template #table>
                <UTable
                  :data="[...data]"
                  :columns="columns"
                  :caption="t('huvela.governance.ethics.worklist.heading')"
                  :on-select="(_event: Event, row: { original: EthicsReferralRow }) => navigateTo(pageOf(row.original))"
                >
                  <template #protocol-cell="{ row }">
                    <NuxtLink
                      :to="pageOf(row.original)"
                      class="font-medium text-highlighted underline-offset-4 hover:underline"
                      @click.stop
                    >
                      {{ row.original.protocol }}
                    </NuxtLink>
                  </template>
                  <template #receivedAt-cell="{ row }">
                    {{ format.instant(row.original.receivedAt) }}
                  </template>
                  <template #sourceArea-cell="{ row }">
                    {{ t(`huvela.governance.ethics.sources.${row.original.sourceArea}`) }}
                  </template>
                  <template #carries-cell="{ row }">
                    <div class="flex flex-wrap gap-1">
                      <UBadge
                        v-for="item in carries(row.original)"
                        :key="item"
                        :label="item"
                        color="neutral"
                        variant="subtle"
                      />
                    </div>
                  </template>
                  <template #state-cell="{ row }">
                    <UBadge
                      :label="t(`huvela.governance.ethics.states.${row.original.state}`)"
                      :icon="row.original.state === 'received' ? 'i-lucide-circle-dot' : 'i-lucide-circle-check'"
                      :color="row.original.state === 'received' ? 'warning' : 'neutral'"
                      variant="subtle"
                    />
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <NuxtLink
                  :to="pageOf(row)"
                  class="flex min-h-16 min-w-0 flex-col gap-1"
                >
                  <span class="font-medium text-highlighted">{{ row.protocol }} · {{ t(`huvela.governance.ethics.sources.${row.sourceArea}`) }}</span>
                  <span class="text-sm text-muted">{{ format.instant(row.receivedAt) }} · {{ t(`huvela.governance.ethics.states.${row.state}`) }}</span>
                  <span class="text-sm text-muted">{{ carries(row).join(' · ') }}</span>
                </NuxtLink>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <EthicsChannelForm
      v-model:open="formOpen"
      :channel="channel.data ?? null"
      @saved="channel.refresh()"
    />
  </ImansPage>
</template>
