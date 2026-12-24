<script setup lang="ts">
/**
 * Hiring, for a manager (`/huvela/team/hiring`): the requisitions they asked for or lead with their
 * state and Slots, the ones waiting for their decision, and the Openings whose hiring team they are
 * on, in their role; "Ask for a hire" for the units they head or manage people in. Rows, no tables,
 * one column on a phone. Candidates to review and the reader's
 * interviews are listed too.
 */
import { computed } from 'vue';
import { InterviewRow, stateColor, useCandidatesToReview, useMyInterviews, useMyOpenings, useMyRequisitions } from '../../../../areas/recruiting';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.recruiting.nav.team_hiring' }],
  permission: 'huvela.recruiting.participate',
});

const { t } = useI18n();
const session = useImansSession();
const canRequest = computed(() => session.can('huvela.recruiting.requisitions_request'));
const requisitions = useMyRequisitions();
const openings = useMyOpenings();
const toReview = useCandidatesToReview();
const interviews = useMyInterviews();
const nothing = computed(() => requisitions.data !== undefined
  && openings.data !== undefined
  && toReview.data?.length === 0
  && interviews.data?.length === 0
  && !requisitions.data.mayRequest
  && requisitions.data.requested.length === 0
  && requisitions.data.awaitingMyDecision.length === 0
  && openings.data.length === 0);
</script>

<template>
  <ImansPage
    id="huvela-team-hiring"
    width="semi"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-user-plus"
        :title="t('huvela.recruiting.nav.team_hiring')"
        :description="t('huvela.recruiting.requisitions.hiring.description')"
      />
    </template>
    <HuvelaNothingForYou
      v-if="nothing"
      icon="i-lucide-user-plus"
      :title="t('huvela.recruiting.requisitions.hiring.nothing_title')"
      :description="t('huvela.recruiting.requisitions.hiring.nothing_description')"
    />
    <div
      v-else
      class="flex flex-col gap-8"
    >
      <HuvelaRegion :query="toReview">
        <template #default="{ data }">
          <section
            v-if="data.length"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.recruiting.evaluation.toReview')" />
            <ul class="divide-y divide-default">
              <li
                v-for="item in data"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/candidacies/${item.id}`"
                  class="flex min-h-16 flex-col justify-center gap-1 py-2"
                >
                  <span class="font-medium text-highlighted">{{ item.name ?? t('huvela.recruiting.evaluation.candidate', { number: item.number }) }} · {{ item.opening.title }}</span>
                  <span
                    v-if="item.stageKind"
                    class="text-sm text-muted"
                  >{{ t(`huvela.recruiting.configuration.stage_kinds.${item.stageKind}`) }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </template>
      </HuvelaRegion>
      <HuvelaRegion :query="interviews">
        <template #default="{ data }">
          <section
            v-if="data.length"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader :title="t('huvela.recruiting.evaluation.interviews')" />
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
          </section>
        </template>
      </HuvelaRegion>
      <HuvelaRegion :query="requisitions">
        <template #default="{ data }">
          <div class="flex flex-col gap-8">
            <div
              v-if="data.mayRequest && canRequest"
              class="flex"
            >
              <UButton
                icon="i-lucide-plus"
                to="/huvela/team/hiring/requisitions/new"
                :label="t('huvela.recruiting.requisitions.hiring.ask')"
              />
            </div>
            <section
              v-if="data.awaitingMyDecision.length > 0"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader
                :title="t('huvela.recruiting.requisitions.hiring.awaiting_title')"
                :description="t('huvela.recruiting.requisitions.hiring.awaiting_description')"
              />
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="item in data.awaitingMyDecision"
                  :key="item.id"
                >
                  <NuxtLink
                    :to="`/huvela/recruiting/requisitions/${item.id}`"
                    class="flex min-h-16 flex-col justify-center gap-1 py-2"
                  >
                    <span class="font-medium text-highlighted">{{ item.number }} · {{ item.title }}</span>
                    <span class="text-sm text-muted">{{ item.unit.name ?? '—' }} · {{ t('huvela.recruiting.requisitions.hiring.slots', item.slots.live) }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </section>
            <section class="flex flex-col gap-2">
              <ImansSectionHeader :title="t('huvela.recruiting.requisitions.hiring.requested_title')" />
              <p
                v-if="data.requested.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.recruiting.requisitions.hiring.requested_empty') }}
              </p>
              <ul
                v-else
                class="flex flex-col divide-y divide-default"
              >
                <li
                  v-for="item in data.requested"
                  :key="item.id"
                >
                  <NuxtLink
                    :to="`/huvela/recruiting/requisitions/${item.id}`"
                    class="flex min-h-16 flex-col justify-center gap-1 py-2"
                  >
                    <span class="flex flex-wrap items-center gap-2 font-medium text-highlighted">
                      {{ item.number }} · {{ item.title }}
                      <UBadge
                        :color="stateColor(item.state)"
                        variant="subtle"
                        :label="t(`huvela.recruiting.requisitions.states.${item.state}`)"
                      />
                    </span>
                    <span class="text-sm text-muted">{{ item.unit.name ?? '—' }} · {{ t('huvela.recruiting.requisitions.list.slots', { free: item.slots.free, live: item.slots.live }) }}</span>
                  </NuxtLink>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </HuvelaRegion>
      <HuvelaRegion
        :query="openings"
        :empty="{ icon: 'i-lucide-briefcase', title: t('huvela.recruiting.requisitions.hiring.openings_empty_title'), description: t('huvela.recruiting.requisitions.hiring.openings_empty_description') }"
      >
        <template #default="{ data }">
          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.recruiting.requisitions.hiring.openings_title')" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/recruiting/openings/${item.id}`"
                  class="flex min-h-16 flex-col justify-center gap-1 py-2"
                >
                  <span class="font-medium text-highlighted">{{ item.number }} · {{ item.title }}</span>
                  <span class="text-sm text-muted">{{ item.myRoles.map((role) => t(`huvela.recruiting.openings.roles.${role}`)).join(', ') }} · {{ t(`huvela.recruiting.openings.states.${item.state}`) }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
