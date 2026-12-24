<script setup lang="ts">
/**
 * Settings → Country packs (ADR 0005): which pack serves each country, what it supports and until
 * when its Statutory Datasets cover, so an administrator knows when Huvela needs an update.
 */
import { CountryPackCard, useCountryPacks } from '../../../kernel/country';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.country.nav.packs' }],
  permission: 'huvela.country.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const packs = useCountryPacks();
</script>

<template>
  <ImansPage
    id="huvela-country-packs"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-globe"
        :title="t('huvela.country.nav.packs')"
        :description="t('huvela.country.page.intro')"
      />
    </template>
    <HuvelaRegion
      :query="packs"
      :empty="{ icon: 'i-lucide-globe', title: t('huvela.country.page.empty.title'), description: t('huvela.country.page.empty.description') }"
    >
      <template #default="{ data }">
        <p class="mb-4 text-sm text-muted">
          {{ t('huvela.country.page.on', { date: format.date(data.on) }) }}
        </p>
        <div class="flex flex-col gap-4">
          <CountryPackCard
            v-for="pack in data.packs"
            :key="pack.code"
            :pack="pack"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
