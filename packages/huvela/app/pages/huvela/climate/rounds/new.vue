<script setup lang="ts">
/**
 * A new Survey Round of a published Survey (`/huvela/climate/rounds/new?survey=<id>`): the wizard
 * with its coverage and suppression forecast; scheduling opens the Round's page.
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import { RoundWizard, useSurvey } from '../../../../areas/climate';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.climate.nav.surveys', to: '/huvela/climate/surveys' }, { labelKey: 'huvela.climate.breadcrumbs.new_round' }],
  permission: 'huvela.climate.manage',
});

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const surveyId = computed(() => String(route.query.survey ?? ''));
const survey = useSurvey(() => surveyId.value);

async function onSaved(id: string): Promise<void> {
  await router.push(`/huvela/climate/rounds/${id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-climate-round-new"
    width="medium"
    :title="t('huvela.climate.rounds.new')"
  >
    <HuvelaRegion
      :query="survey"
      :not-found="{ icon: 'i-lucide-clipboard-x', title: t('huvela.climate.surveys.not_found.title'), description: t('huvela.climate.surveys.not_found.description'), actionLabel: t('huvela.climate.surveys.back'), actionTo: '/huvela/climate/surveys' }"
    >
      <template #default="{ data: view }">
        <RoundWizard
          :survey="view"
          @saved="onSaved"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
