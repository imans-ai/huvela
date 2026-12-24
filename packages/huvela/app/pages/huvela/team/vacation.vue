<script setup lang="ts">
/**
 * My team's vacation (`/huvela/team/vacation`): the reports whose vacation must be programmed, by
 * bucket, and proposing dates on a report's behalf (the line manager decides a proposal; HR
 * confirms what needs an override). Opened from the "propose dates" notification and the team
 * time-off page.
 */
import { computed, ref } from 'vue';
import { type LotRow, type RiskItem, RiskList, VacationForm, placeableLots, useVacationOf, useVacationRisks } from '../../../areas/time-off';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.time_off_programming.team.title' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const toast = useToast();
const risks = useVacationRisks(() => ({}), 'team');
const target = ref<string | null>(null);
const lotId = ref<string | null>(null);
const lots = ref<readonly LotRow[]>([]);
const vacationOf = useVacationOf('team');
const formOpen = ref(false);

async function propose(item: RiskItem) {
  const view = await vacationOf(item.relationshipId);
  const placeable = view?.status === 'supported' ? placeableLots(view.lots) : [];
  if (placeable.length === 0) {
    toast.add({ title: t('huvela.time_off_programming.page.load_failed'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  target.value = item.relationshipId;
  lotId.value = item.lotId;
  lots.value = placeable;
  formOpen.value = true;
}

async function saved() {
  toast.add({ title: t('huvela.time_off_programming.team.proposed'), color: 'success', icon: 'i-lucide-check' });
  await risks.refresh();
}

const empty = computed(() => ({ icon: 'i-lucide-calendar-check', title: t('huvela.time_off_programming.team.empty.title'), description: t('huvela.time_off_programming.team.empty.description') }));
</script>

<template>
  <ImansPage
    id="huvela-team-vacation"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-sun"
        :title="t('huvela.time_off_programming.team.title')"
        :description="t('huvela.time_off_programming.team.intro')"
      />
    </template>
    <HuvelaRegion
      :query="risks"
      :empty="empty"
    >
      <template #default="{ data }">
        <RiskList
          :items="data.items"
          can-program
          @program="propose"
        />
      </template>
    </HuvelaRegion>
    <VacationForm
      v-if="target"
      v-model:open="formOpen"
      lens="team"
      :relationship-id="target"
      :lots="lots"
      :lot-id="lotId"
      @saved="saved"
    />
  </ImansPage>
</template>
