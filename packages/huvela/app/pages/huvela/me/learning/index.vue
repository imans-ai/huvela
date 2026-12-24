<script setup lang="ts">
import { LearningRequestForm, MentoringList, MyLearningList, OnlineLearningList } from '../../../../areas/learning';
/**
 * What I have to do, my Certifications and certificates, the catalogue, my requests and mentoring
 * (`/huvela/me/learning`).
 */
definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.learning.nav.my_learning' }],
  permission: 'huvela.learning.my_records',
});

const { t } = useI18n();
const tab = ref('learning');
const tabs = computed(() => [
  { value: 'learning', label: t('huvela.learning.nav.my_learning') },
  { value: 'mentoring', label: t('huvela.learning_mentoring.title') },
]);
</script>

<template>
  <ImansPage
    id="huvela-me-learning"
    width="medium"
  >
    <UTabs
      v-model="tab"
      :items="tabs"
      :content="false"
    />
    <MentoringList v-if="tab === 'mentoring'" />
    <template v-else>
      <OnlineLearningList />
      <MyLearningList lens="my-learning" />
      <UButton
        to="/huvela/me/learning/suggestions"
        variant="link"
        :label="t('huvela.learningPaths.suggestions')"
      />
      <LearningRequestForm />
    </template>
  </ImansPage>
</template>
