<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.catalogue', to: '/huvela/insights/catalogue' }],
  permission: 'huvela.insights.view',
});

interface Definition {
  labelKey: string;
  formulaKey: string;
  owner: string;
  sources: readonly string[];
  tier: string;
  versions: readonly { version: number; changelogKey: string }[];
}

const { t } = useI18n();
const route = useRoute();
const metric = useHuvelaQuery<Definition>(() => `/api/huvela/ui/insights/catalogue/${encodeURIComponent(String(route.params.metric))}`);
</script>

<template>
  <ImansPage
    id="huvela-insights-metric"
    width="medium"
  >
    <HuvelaRegion :query="metric">
      <template #default="{ data }">
        <ImansPageIntro
          icon="i-lucide-book-open"
          :title="t(data.labelKey)"
          :description="t(data.formulaKey)"
        />
        <dl class="grid gap-4">
          <div>
            <dt class="font-medium">
              {{ t('huvela.insights.catalogue.owner') }}
            </dt>
            <dd class="text-sm text-muted">
              {{ data.owner }}
            </dd>
          </div>
          <div>
            <dt class="font-medium">
              {{ t('huvela.insights.catalogue.sources') }}
            </dt>
            <dd class="break-words text-sm text-muted">
              {{ data.sources.join(', ') }}
            </dd>
          </div>
          <div>
            <dt class="font-medium">
              {{ t('huvela.insights.catalogue.tier') }}
            </dt>
            <dd class="text-sm text-muted">
              {{ t(`huvela.insights.catalogue.tiers.${data.tier}`) }}
            </dd>
          </div>
          <div>
            <dt class="font-medium">
              {{ t('huvela.insights.catalogue.changelog') }}
            </dt>
            <dd>
              <ol class="space-y-2 text-sm text-muted">
                <li
                  v-for="item in data.versions"
                  :key="item.version"
                >
                  {{ t('huvela.insights.catalogue.version', { version: item.version }) }} · {{ t(item.changelogKey) }}
                </li>
              </ol>
            </dd>
          </div>
        </dl>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
