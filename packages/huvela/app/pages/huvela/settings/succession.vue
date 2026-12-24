<script setup lang="ts">
import { useSuccessionSettings } from '../../../areas/succession';
import { itemLabel } from '../../../kernel/catalog';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.succession.nav.settings' }],
  permission: 'huvela.succession.configure',
});

const { t, locale } = useI18n();
const settings = useSuccessionSettings();
</script>

<template>
  <ImansPage
    id="huvela-settings-succession"
    width="full"
  >
    <HuvelaRegion :query="settings">
      <template #default="{ data }">
        <div class="grid gap-4 @3xl:grid-cols-2">
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.succession.catalog.readiness')"
              :description="t('huvela.succession.settings.readinessDescription')"
            />
            <ol
              v-if="data.readiness.items.length"
              class="divide-y divide-default"
            >
              <li
                v-for="item in data.readiness.items"
                :key="item.code"
                class="flex flex-wrap items-center justify-between gap-2 py-3"
              >
                {{ itemLabel(item, locale, data.readiness.defaultLocale, t) }}
                <UBadge
                  v-if="!item.active"
                  color="neutral"
                  variant="subtle"
                  :label="t('huvela.succession.settings.inactive')"
                />
              </li>
            </ol>
            <p
              v-else
              class="text-muted"
            >
              {{ t('huvela.succession.settings.noLevels') }}
            </p>
            <UButton
              to="/huvela/settings/catalogs/succession.readiness"
              variant="outline"
              icon="i-lucide-list"
              :label="t('huvela.succession.settings.openCatalog')"
            />
          </UCard>
          <UCard>
            <ImansSectionHeader
              :title="t('huvela.succession.settings.periods')"
              :description="t('huvela.succession.settings.periodsDescription')"
            />
            <dl class="divide-y divide-default">
              <div
                v-for="(months, kind) in data.reviewPeriods"
                :key="kind"
                class="flex flex-wrap justify-between gap-2 py-3"
              >
                <dt>{{ t(`huvela.succession.settings.${kind}`) }}</dt>
                <dd>{{ t('huvela.succession.settings.months', months) }}</dd>
              </div>
            </dl>
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
