<script setup lang="ts">
import { ClassificationWorklist } from '../../../areas/pay';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.classifications' }],
  permission: 'huvela.pay.view',
});
</script>

<template>
  <ImansPage
    id="huvela-pay-classifications"
    width="full"
  >
    <ClassificationWorklist />
  </ImansPage>
</template>
