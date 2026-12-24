<script setup lang="ts">
/**
 * My team › Growth (`/huvela/team/growth`): 1:1 series with my reports and their cadence, my
 * reports' Development Plans, feedback requests about my reports and what other areas add (session
 * 17: `learning`'s mentoring), each a section its owner registers (`registerGrowthSection`, lens
 * `team`), drawn in order.
 */
import { computed } from 'vue';
import { growthSections } from '../../../areas/performance';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.performance.nav.team_growth' }],
  permission: 'huvela.team.use',
});

const sections = computed(() => growthSections('team'));
</script>

<template>
  <ImansPage
    id="huvela-team-growth"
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
