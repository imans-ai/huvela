<script setup lang="ts">
/**
 * One of the Person's Applications (`/huvela/me/assessments/[id]`): answering while it is under
 * way, then its result. An offer is answered from the list; a declined or expired one only says so.
 */
import { computed, watch } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import AnswerSheet from './AnswerSheet.vue';
import ResultScreen from './ResultScreen.vue';
import { localized } from './model';
import { useMyApplications } from './queries';

const props = defineProps<{ applicationId: string }>();

const { t, locale } = useI18n();
const { setBreadcrumbTitle } = useImansBreadcrumbs();
const applications = useMyApplications();
const application = computed(() => applications.data?.find(item => item.id === props.applicationId) ?? null);

watch(application, (item) => {
  if (item) setBreadcrumbTitle(localized(item.name, locale.value));
}, { immediate: true });
</script>

<template>
  <HuvelaRegion :query="applications">
    <template #default>
      <ImansEmptyState
        v-if="!application"
        icon="i-lucide-compass"
        :heading-level="2"
        :title="t('huvela.assessments.application.not_found_title')"
        :description="t('huvela.assessments.application.not_found_description')"
      />
      <AnswerSheet
        v-else-if="application.state === 'accepted' || application.state === 'in_progress'"
        :application-id="application.id"
        @completed="applications.refresh()"
      />
      <ResultScreen
        v-else-if="application.result"
        :result-id="application.result.id"
        @deleted="applications.refresh()"
      />
      <ImansEmptyState
        v-else
        icon="i-lucide-compass"
        :heading-level="2"
        :title="t(`huvela.assessments.application_states.${application.state}`)"
        :description="t('huvela.assessments.application.closed_description')"
      />
    </template>
  </HuvelaRegion>
</template>
