<script setup lang="ts">
/**
 * Governance → Integrity and health (ADR 0011): whether the Organization's Evidence Chain is intact
 * (every audit event and piece of Evidence chained by its hash, none changed or missing), and the
 * internal deliveries the outbox gave up on after its last attempt.
 */
import { useChainVerification, useFailedDeliveries } from '../../../areas/governance';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance', to: '/huvela/governance' }, { labelKey: 'huvela.governance.nav.health' }],
  permission: 'huvela.audit.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const chain = useChainVerification();
const deliveries = useFailedDeliveries();

const columns = computed(() => [
  { accessorKey: 'type', header: t('huvela.governance.health.columns.event') },
  { accessorKey: 'subscriber', header: t('huvela.governance.health.columns.subscriber') },
  { accessorKey: 'attempts', header: t('huvela.governance.health.columns.attempts') },
  { accessorKey: 'failedAt', header: t('huvela.governance.health.columns.failed_at') },
  { accessorKey: 'lastError', header: t('huvela.governance.health.columns.error') },
]);

const deliveriesEmpty = computed(() => ({
  icon: 'i-lucide-circle-check',
  title: t('huvela.governance.health.deliveries.empty.title'),
  description: t('huvela.governance.health.deliveries.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-governance-health"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-activity"
        :title="t('huvela.governance.nav.health')"
        :description="t('huvela.governance.health.intro')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <UCard>
        <ImansSectionHeader
          :title="t('huvela.governance.health.chain.title')"
          :level="2"
        >
          <template #actions>
            <UButton
              :label="t('huvela.governance.health.chain.verify')"
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="outline"
              @click="chain.refresh()"
            />
          </template>
        </ImansSectionHeader>
        <HuvelaRegion :query="chain">
          <template #default="{ data }">
            <UAlert
              v-if="data.valid"
              color="success"
              variant="subtle"
              icon="i-lucide-shield-check"
              :title="t('huvela.governance.health.chain.valid')"
              :description="t('huvela.governance.health.chain.valid_detail', { count: data.checked, head: data.head.hash.slice(0, 16) })"
            />
            <UAlert
              v-else
              color="error"
              variant="subtle"
              icon="i-lucide-shield-alert"
              :title="t('huvela.governance.health.chain.broken')"
              :description="t(`huvela.governance.health.chain.problems.${data.problem}`, { sequence: data.sequence })"
            />
          </template>
        </HuvelaRegion>
      </UCard>
      <UCard>
        <ImansSectionHeader
          :title="t('huvela.governance.health.deliveries.title')"
          :description="t('huvela.governance.health.deliveries.description')"
          :level="2"
        />
        <HuvelaRegion
          :query="deliveries"
          :empty="deliveriesEmpty"
        >
          <template #default="{ data }">
            <HuvelaTable
              :data="data"
              :caption="t('huvela.governance.health.deliveries.title')"
            >
              <template #table>
                <UTable
                  :data="[...data]"
                  :columns="columns"
                  :caption="t('huvela.governance.health.deliveries.title')"
                >
                  <template #failedAt-cell="{ row }">
                    {{ row.original.failedAt ? format.instant(row.original.failedAt) : '—' }}
                  </template>
                  <template #lastError-cell="{ row }">
                    <span class="text-sm text-muted">{{ row.original.lastError ?? '—' }}</span>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-1">
                  <span class="font-medium text-highlighted">{{ row.type }}</span>
                  <span class="text-sm">{{ row.subscriber }} · {{ t('huvela.governance.health.attempts', { count: row.attempts }) }}</span>
                  <span class="text-sm text-muted">{{ row.lastError ?? '—' }}</span>
                </div>
              </template>
            </HuvelaTable>
          </template>
        </HuvelaRegion>
      </UCard>
    </div>
  </ImansPage>
</template>
