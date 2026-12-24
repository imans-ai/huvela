<script setup lang="ts">
/**
 * Succession Plans (`/huvela/succession/plans`).
 */
import { SuccessionDesk } from '../../../../areas/succession';
import { useAccess } from '../../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.succession.nav.overview', to: '/huvela/succession' }, { labelKey: 'huvela.succession.nav.plans' }],
  permission: 'huvela.succession.read',
});

const { t } = useI18n();
const access = useAccess();
const intake = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-succession-plans"
    width="full"
  >
    <UButton
      v-if="access.mayUse('huvela.succession.manage') && access.mayUse('huvela.talent.manage')"
      :label="t(intake ? 'huvela.succession.nav.plans' : 'huvela.succession.intake.title')"
      @click="intake = !intake"
    />
    <SuccessionDesk
      :key="intake ? 'intake' : 'plans'"
      :view="intake ? 'intake' : 'plans'"
    />
  </ImansPage>
</template>
