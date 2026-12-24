<script setup lang="ts">
import { MentoringList } from '../../../areas/learning';
import { useAccess } from '../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.learning.nav.overview', to: '/huvela/learning' }, { labelKey: 'huvela.learning.nav.mentoring' }],
  permission: 'huvela.learning.view',
});

const access = useAccess();
</script>

<template>
  <ImansPage
    id="huvela-learning-mentoring"
    width="full"
  >
    <MentoringList :manage="access.mayOpen('huvela.learning.manage')" />
  </ImansPage>
</template>
