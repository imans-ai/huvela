<script setup lang="ts">
/**
 * My team › Performance (`/huvela/team/performance`): what the viewer has to do as Reviewing
 * Manager (forms to write about a report, Conclusions to write, results to release), then every
 * review they conduct, also for people who no longer report to them, with its stage. Phone-first:
 * large rows, no table. A viewer who conducts no review sees why the page is empty.
 */
import { computed } from 'vue';
import { useCalibrationSessions, useMyPerformanceWork, useTeamReviews } from '../../../../areas/performance';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.performance.nav.team_performance' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const format = useTimeFormat();
const work = useMyPerformanceWork();
const reviews = useTeamReviews();
const sessions = useCalibrationSessions();
const participantSessions = computed(() => (sessions.data ?? []).filter(session => !session.facilitates));

const todo = computed(() => (work.data ?? []).filter(item => !item.self));
const linkOf = (item: { kind: string; raterId: string | null; reviewId: string }) => (item.kind === 'form' && item.raterId ? `/huvela/me/performance/forms/${item.raterId}` : `/huvela/team/performance/reviews/${item.reviewId}`);
const ICONS = { form: 'i-lucide-clipboard-pen', conclusion: 'i-lucide-pen-line', release: 'i-lucide-send' } as const;
const ROW = 'group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';
</script>

<template>
  <ImansPage
    id="huvela-team-performance"
    width="medium"
  >
    <section
      v-if="participantSessions.length > 0"
      class="mb-6 flex flex-col gap-2"
    >
      <h2 class="text-lg font-semibold">
        {{ t('huvela.performance.calibration.title') }}
      </h2>
      <UButton
        v-for="session in participantSessions"
        :key="session.id"
        color="neutral"
        variant="outline"
        class="min-h-16 justify-start"
        :label="session.name"
        :to="`/huvela/team/calibration/${session.id}`"
      />
    </section>
    <HuvelaRegion :query="reviews">
      <template #default="{ data: rows }">
        <HuvelaNothingForYou
          v-if="rows.length === 0"
          icon="i-lucide-star"
          :title="t('huvela.performance.team.nothing.title')"
          :description="t('huvela.performance.team.nothing.description')"
        />
        <div
          v-else
          class="flex flex-col gap-8"
        >
          <section
            v-if="todo.length > 0"
            class="flex flex-col gap-3"
            aria-labelledby="team-performance-todo"
          >
            <h2
              id="team-performance-todo"
              class="font-heading text-lg font-semibold text-highlighted"
            >
              {{ t('huvela.performance.team.todo_heading', { count: todo.length }) }}
            </h2>
            <ul
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="item in todo"
                :key="`${item.kind}-${item.raterId ?? item.reviewId}`"
              >
                <NuxtLink
                  :to="linkOf(item)"
                  :class="ROW"
                >
                  <UIcon
                    :name="ICONS[item.kind]"
                    class="size-6 shrink-0 text-dimmed"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block font-heading text-base font-medium text-highlighted">
                      {{ t(`huvela.performance.team.work.${item.kind}`, { name: item.reviewee }) }}
                    </span>
                    <span class="mt-1 block text-sm text-muted">
                      {{ item.cycleName }} · {{ t('huvela.performance.me.due', { date: format.date(item.due) }) }}
                    </span>
                  </span>
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="size-5 shrink-0 text-dimmed"
                    aria-hidden="true"
                  />
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section
            class="flex flex-col gap-3"
            aria-labelledby="team-performance-reviews"
          >
            <h2
              id="team-performance-reviews"
              class="font-heading text-lg font-semibold text-highlighted"
            >
              {{ t('huvela.performance.team.reviews_heading', { count: rows.length }) }}
            </h2>
            <ul
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="row in rows"
                :key="row.id"
              >
                <NuxtLink
                  :to="`/huvela/team/performance/reviews/${row.id}`"
                  :class="ROW"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block font-heading text-base font-medium text-highlighted">
                      {{ row.reviewee }}
                    </span>
                    <span class="mt-1 block text-sm text-muted">
                      {{ row.cycleName }} · {{ t(`huvela.performance.review_states.${row.state}`) }}
                    </span>
                    <span class="mt-1 block text-xs text-muted">
                      {{ t('huvela.performance.team.forms', {
                        self: row.selfState ? t(`huvela.performance.rater_states.${row.selfState}`) : '—',
                        manager: row.managerState ? t(`huvela.performance.rater_states.${row.managerState}`) : '—',
                      }) }}
                    </span>
                    <span
                      v-if="row.flags.length > 0"
                      class="mt-2 flex flex-wrap gap-2"
                    >
                      <UBadge
                        v-for="flag in row.flags"
                        :key="flag"
                        color="warning"
                        variant="subtle"
                        icon="i-lucide-flag"
                        :label="t(`huvela.performance.flags.${flag}`)"
                      />
                    </span>
                  </span>
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="size-5 shrink-0 text-dimmed"
                    aria-hidden="true"
                  />
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
