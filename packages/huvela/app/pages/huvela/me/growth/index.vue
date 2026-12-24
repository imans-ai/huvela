<script setup lang="ts">
/**
 * For me › Growth (`/huvela/me/growth`): Feedback, 1:1s and the Development Plan, each a section
 * its operation group registers (`registerGrowthSection`, lens `me`), drawn in order; each section
 * shows its own empty state with the first action.
 */
import { computed } from 'vue';
import { growthSections } from '../../../../areas/performance';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_growth' }],
  permission: 'huvela.self.use',
});

const sections = computed(() => growthSections('me'));
</script>

<template>
  <ImansPage
    id="huvela-me-growth"
    width="medium"
  >
    <div class="flex flex-col gap-8">
      <component
        :is="section.component"
        v-for="section in sections"
        :key="section.id"
      />
    </div>
  </ImansPage>
</template>
