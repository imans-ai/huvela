<script setup lang="ts">
/**
 * My Development Plan (`/huvela/me/growth/plan`).
 */
import { DevelopmentPlan, useMyPlan } from '../../../../areas/performance';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_growth', to: '/huvela/me/growth' }, { labelKey: 'huvela.performance.breadcrumbs.plan' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const plans = useMyPlan();
</script>

<template>
  <ImansPage
    id="huvela-me-growth-plan"
    width="medium"
  >
    <HuvelaRegion
      :query="plans"
      :not-found="{ icon: 'i-lucide-trending-up', title: t('huvela.performance.development.not_found.title'), description: t('huvela.performance.development.not_found.description') }"
    >
      <template #default="{ data }">
        <DevelopmentPlan
          :plans="data"
          :review-id="typeof route.query.review === 'string' ? route.query.review : undefined"
          @changed="plans.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
