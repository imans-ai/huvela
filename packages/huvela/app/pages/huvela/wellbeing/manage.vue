<script setup lang="ts">
import { WellbeingManage } from '../../../areas/wellbeing';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.wellbeing.nav.manage' }],
  permission: 'huvela.wellbeing.manage',
});
</script>

<template>
  <ImansPage
    id="huvela-wellbeing-manage"
    width="full"
  >
    <WellbeingManage />
  </ImansPage>
</template>
