<script setup lang="ts">
/**
 * Governance: what needs attention (requests and incidents past their deadlines, holds in force,
 * disposal awaiting approval, deliveries given up on), then the section's pages.
 */
import { useGovernanceOverview } from '../../../areas/governance';
import { HuvelaRegion, HuvelaSectionLanding } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'governance',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.governance' }],
  permission: 'huvela.governance.view',
});

const { t } = useI18n();
const overview = useGovernanceOverview();

interface Tile {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly note: string | null;
  readonly attention: boolean;
  readonly to: string;
}

function tiles(data: NonNullable<typeof overview.data>): Tile[] {
  const list: Tile[] = [
    {
      key: 'requests',
      label: t('huvela.governance.overview.requests'),
      value: data.requests.open,
      note: data.requests.overdue > 0 ? t('huvela.governance.overview.overdue', { count: data.requests.overdue }) : null,
      attention: data.requests.overdue > 0,
      to: '/huvela/governance/requests',
    },
    {
      key: 'incidents',
      label: t('huvela.governance.overview.incidents'),
      value: data.incidents.open,
      note: data.incidents.overdue > 0 ? t('huvela.governance.overview.overdue', { count: data.incidents.overdue }) : null,
      attention: data.incidents.overdue > 0,
      to: '/huvela/governance/incidents',
    },
  ];
  if (data.holdsInForce !== null) {
    list.push({ key: 'holds', label: t('huvela.governance.overview.holds'), value: data.holdsInForce, note: null, attention: false, to: '/huvela/governance/holds' });
  }
  if (data.batchesAwaitingApproval !== null) {
    list.push({
      key: 'disposal',
      label: t('huvela.governance.overview.disposal'),
      value: data.batchesAwaitingApproval,
      note: null,
      attention: data.batchesAwaitingApproval > 0,
      to: '/huvela/governance/disposal',
    });
  }
  if (data.failedDeliveries !== null) {
    list.push({
      key: 'deliveries',
      label: t('huvela.governance.overview.deliveries'),
      value: data.failedDeliveries,
      note: null,
      attention: data.failedDeliveries > 0,
      to: '/huvela/governance/health',
    });
  }
  return list;
}
</script>

<template>
  <ImansPage
    id="huvela-governance"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-shield-check"
        :title="t('huvela.nav.sections.governance')"
        :description="t('huvela.governance.overview.intro')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <section :aria-label="t('huvela.governance.overview.attention')">
        <HuvelaRegion :query="overview">
          <template #default="{ data }">
            <ul
              role="list"
              class="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3"
            >
              <li
                v-for="tile in tiles(data)"
                :key="tile.key"
              >
                <NuxtLink
                  :to="tile.to"
                  class="flex min-h-16 flex-col gap-1 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
                >
                  <span class="text-sm text-muted">{{ tile.label }}</span>
                  <span class="text-2xl font-semibold text-highlighted">{{ tile.value }}</span>
                  <UBadge
                    v-if="tile.note"
                    class="self-start"
                    :label="tile.note"
                    :color="tile.attention ? 'error' : 'neutral'"
                    variant="subtle"
                  />
                </NuxtLink>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
      <HuvelaSectionLanding
        section="governance"
        :nothing-for-you="{ title: t('huvela.governance.nothing.title'), description: t('huvela.governance.nothing.description') }"
      />
    </div>
  </ImansPage>
</template>
