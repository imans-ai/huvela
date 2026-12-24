<script setup lang="ts">
/**
 * The requisition form for a manager (`/huvela/team/hiring/requisitions/new`): asks for a hire for
 * one of the units the manager heads or manages people in. The form opens with the page; a saved
 * draft opens its record, where the manager submits it; closing the form goes back to "Hiring".
 */
import { onMounted, ref, watch } from 'vue';
import { RequisitionForm, type RequisitionResult } from '../../../../../areas/recruiting';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.recruiting.nav.team_hiring', to: '/huvela/team/hiring' }, { labelKey: 'huvela.recruiting.breadcrumbs.new_requisition' }],
  permission: 'huvela.recruiting.requisitions_request',
});

const { t } = useI18n();
const open = ref(false);
let saved = false;

onMounted(() => {
  open.value = true;
});

watch(open, async (opened) => {
  if (!opened && !saved) await navigateTo('/huvela/team/hiring');
});

async function created(result: RequisitionResult) {
  saved = true;
  await navigateTo(`/huvela/recruiting/requisitions/${result.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-team-hiring-new"
    width="semi"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-plus"
        :title="t('huvela.recruiting.breadcrumbs.new_requisition')"
        :description="t('huvela.recruiting.requisitions.form.intro')"
      />
    </template>
    <div class="flex">
      <UButton
        icon="i-lucide-file-plus"
        :label="t('huvela.recruiting.requisitions.hiring.ask')"
        @click="open = true"
      />
    </div>
    <RequisitionForm
      v-model:open="open"
      @saved="created"
    />
  </ImansPage>
</template>
