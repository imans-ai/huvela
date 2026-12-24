<script setup lang="ts">
import { InterviewRow, useMyInterviews, useMyScorecards } from '../../../../areas/recruiting';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.recruiting.nav.my_interviews' }],
  permission: 'huvela.recruiting.participate',
});

const { t } = useI18n();
const key = 'huvela.recruiting.evaluation';
const interviews = useMyInterviews();
const scorecards = useMyScorecards();
</script>

<template>
  <ImansPage
    id="huvela-me-interviews"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-messages-square"
        :title="t('huvela.recruiting.nav.my_interviews')"
        description=""
      />
    </template>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader :title="t(`${key}.scorecards`)" />
      <HuvelaRegion
        :query="scorecards"
        :empty="{ icon: 'i-lucide-clipboard-list', title: t(`${key}.noScorecards`) }"
      >
        <template #default="{ data }">
          <ul class="divide-y divide-default">
            <li
              v-for="item in data"
              :key="item.id"
            >
              <NuxtLink
                :to="`/huvela/me/interviews/scorecards/${item.id}`"
                class="flex min-h-16 flex-col justify-center gap-1 py-2"
              >
                <span class="font-medium text-highlighted">{{ item.candidate.name ?? t(`${key}.candidate`, { number: item.candidate.number }) }} · {{ item.candidate.opening.title }}</span>
                <span class="text-sm text-muted">{{ t(`${key}.scorecardStates.${item.state}`) }}<template v-if="item.dueOn"> · {{ t(`${key}.due`, { date: item.dueOn }) }}</template></span>
              </NuxtLink>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader :title="t(`${key}.interviews`)" />
      <HuvelaRegion
        :query="interviews"
        :empty="{ icon: 'i-lucide-calendar-clock', title: t(`${key}.noInterviews`) }"
      >
        <template #default="{ data }">
          <ul class="divide-y divide-default">
            <li
              v-for="item in data"
              :key="item.id"
            >
              <InterviewRow
                :interview="item"
                @changed="interviews.refresh()"
              />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
  </ImansPage>
</template>
