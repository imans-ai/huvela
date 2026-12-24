<script setup lang="ts">
import { InterviewRow, useRecruitingInterviews } from '../../../areas/recruiting';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.worklist', to: '/huvela/recruiting' }, { labelKey: 'huvela.recruiting.nav.interviews' }],
  permission: 'huvela.recruiting.view',
});

const { t } = useI18n();
const interviews = useRecruitingInterviews();
</script>

<template>
  <ImansPage
    id="huvela-recruiting-interviews"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-clock"
        :title="t('huvela.recruiting.nav.interviews')"
        description=""
      />
    </template>
    <HuvelaRegion
      :query="interviews"
      :empty="{ icon: 'i-lucide-calendar-clock', title: t('huvela.recruiting.evaluation.noInterviews') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/recruiting/candidacies/${item.candidate.candidacyId}`"
              class="text-primary"
            >
              {{ t('huvela.recruiting.evaluation.openCandidacy') }}
            </NuxtLink>
            <InterviewRow
              :interview="item"
              @changed="interviews.refresh()"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
