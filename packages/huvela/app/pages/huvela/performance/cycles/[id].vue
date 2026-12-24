<script setup lang="ts">
/**
 * One Review Cycle (`/huvela/performance/cycles/[id]`): its template, period, stage dates and
 * progress by state; while a draft, the population it would take with the launch and the cancel;
 * once running, the reviews HR's Grant reaches, each opening HR's view of the review, and the
 * release of every review that is ready. A programme's cycle gathers one anchor month: each review
 * shows its anchor date and the day it opens, and a review still `pending` has no Reviewing Manager
 * pinned yet.
 */
import { computed } from 'vue';
import {
  type CycleReviewRow, PopulationList, localized, useCycle, useCycleCommands, useCyclePopulation, useCycleReviews,
} from '../../../../areas/performance';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.cycles', to: '/huvela/performance/cycles' }, { labelKey: 'huvela.performance.breadcrumbs.cycle' }],
  permission: 'huvela.performance.view',
});

const { t, locale } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const session = useImansSession();
const cycleId = computed(() => String(route.params.id));
const cycle = useCycle(cycleId);
const reviews = useCycleReviews(cycleId);
const population = useCyclePopulation(cycleId);
const commands = useCycleCommands(cycleId);
const canManage = computed(() => session.can('huvela.performance.manage'));
const isDraft = computed(() => cycle.data?.state === 'draft');

const STATES = ['pending', 'collecting', 'concluding', 'ready', 'released', 'cancelled', 'interrupted'] as const;
const columns = computed(() => [
  { accessorKey: 'displayName', header: t('huvela.performance.cycles.reviewee') },
  { accessorKey: 'reviewingManager', header: t('huvela.performance.cycles.reviewing_manager') },
  { accessorKey: 'state', header: t('huvela.performance.cycles.state') },
  { accessorKey: 'forms', header: t('huvela.performance.cycles.forms') },
  ...(cycle.data?.programme ? [{ accessorKey: 'anchor', header: t('huvela.performance.cycles.anchor_date') }] : []),
]);
const managerOf = (row: CycleReviewRow) => (row.state === 'pending' ? '—' : row.reviewingManager ?? t('huvela.performance.flags.no_reviewing_manager'));
const anchorOf = (row: CycleReviewRow) => (row.anchor
  ? t('huvela.performance.cycles.anchor_on', { date: format.date(row.anchor.date), opens: row.anchor.opensOn ? format.date(row.anchor.opensOn) : '—' })
  : '—');
const formsOf = (row: CycleReviewRow) => t('huvela.performance.team.forms', {
  self: row.selfState ? t(`huvela.performance.rater_states.${row.selfState}`) : '—',
  manager: row.managerState ? t(`huvela.performance.rater_states.${row.managerState}`) : '—',
});

async function launch(): Promise<void> {
  const view = cycle.data;
  const found = population.data;
  if (!view || !found) return;
  const confirmed = await confirm({
    title: t('huvela.performance.cycles.launch_confirm_title', { name: view.name }),
    description: t('huvela.performance.cycles.launch_confirm_description', { count: found.counts.included }),
    confirmLabel: t('huvela.performance.cycles.launch'),
  });
  if (!confirmed) return;
  const done = await commands.launch.run({ previewHash: found.hash }, { expectedVersion: view.version });
  if (!done) {
    toast.add({ title: commands.launch.message ?? '', color: 'error' });
    await population.refresh();
    return;
  }
  await Promise.all([cycle.refresh(), reviews.refresh()]);
}

async function cancel(): Promise<void> {
  const view = cycle.data;
  if (!view) return;
  const confirmed = await confirm({
    title: t('huvela.performance.cycles.cancel_confirm_title', { name: view.name }),
    description: t('huvela.performance.cycles.cancel_confirm_description'),
    confirmLabel: t('huvela.performance.cycles.cancel'),
    destructive: true,
  });
  if (!confirmed) return;
  const done = await commands.cancel.run({ reason: t('huvela.performance.cycles.cancel_reason') }, { expectedVersion: view.version });
  if (done) await cycle.refresh();
}

async function releaseAll(): Promise<void> {
  const view = cycle.data;
  if (!view) return;
  const confirmed = await confirm({
    title: t('huvela.performance.cycles.release_confirm_title', { count: view.counts.ready ?? 0 }),
    description: t('huvela.performance.cycles.release_confirm_description'),
    confirmLabel: t('huvela.performance.release.action'),
  });
  if (!confirmed) return;
  const done = await commands.release.run({});
  if (!done) {
    toast.add({ title: commands.release.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.performance.cycles.released_count', { count: done.released }), color: 'success' });
  await Promise.all([cycle.refresh(), reviews.refresh()]);
}
</script>

<template>
  <ImansPage
    id="huvela-performance-cycle"
    width="full"
    :title="cycle.data?.name"
  >
    <HuvelaRegion :query="cycle">
      <template #default="{ data: view }">
        <div class="flex flex-col gap-6">
          <section class="flex flex-col gap-3">
            <p class="text-sm text-muted">
              {{ localized(view.template.name, locale) }} · {{ format.date(view.period.from) }} – {{ format.date(view.period.to) }}
            </p>
            <UBadge
              class="self-start"
              color="neutral"
              variant="subtle"
              :label="t(`huvela.performance.cycle_states.${view.state}`)"
            />
            <dl class="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-4">
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.cycles.answering_due') }}
                </dt>
                <dd class="text-default">
                  {{ format.date(view.schedule.answeringDue) }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.cycles.cutoff') }}
                </dt>
                <dd class="text-default">
                  {{ format.date(view.schedule.answeringCutoff) }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.cycles.conclusion_due') }}
                </dt>
                <dd class="text-default">
                  {{ format.date(view.schedule.conclusionDue) }}
                </dd>
              </div>
              <div>
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.cycles.release_window') }}
                </dt>
                <dd class="text-default">
                  {{ format.date(view.schedule.releaseFrom) }} – {{ format.date(view.schedule.releaseUntil) }}
                </dd>
              </div>
            </dl>
            <ul
              v-if="view.total > 0"
              role="list"
              class="flex flex-wrap gap-2"
            >
              <template
                v-for="state in STATES"
                :key="state"
              >
                <li v-if="view.counts[state]">
                  <UBadge
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.performance.cycles.count_in_state', { state: t(`huvela.performance.review_states.${state}`), count: view.counts[state] })"
                  />
                </li>
              </template>
            </ul>
          </section>

          <section
            v-if="isDraft"
            class="flex flex-col gap-4"
          >
            <h2 class="font-heading text-lg font-semibold text-highlighted">
              {{ t('huvela.performance.cycles.step_population') }}
            </h2>
            <HuvelaRegion :query="population">
              <template #default="{ data: found }">
                <PopulationList :preview="found" />
              </template>
            </HuvelaRegion>
            <div
              v-if="canManage"
              class="flex flex-col gap-2 @md:flex-row"
            >
              <UButton
                class="min-h-11 justify-center"
                icon="i-lucide-rocket"
                :loading="commands.launch.pending"
                :disabled="!population.data || population.data.counts.included === 0"
                :label="t('huvela.performance.cycles.launch')"
                @click="launch"
              />
              <UButton
                class="min-h-11 justify-center"
                color="neutral"
                variant="outline"
                :loading="commands.cancel.pending"
                :label="t('huvela.performance.cycles.cancel')"
                @click="cancel"
              />
            </div>
          </section>

          <section
            v-else
            class="flex flex-col gap-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="font-heading text-lg font-semibold text-highlighted">
                {{ t('huvela.performance.cycles.reviews_heading') }}
              </h2>
              <UButton
                v-if="canManage && (view.counts.ready ?? 0) > 0"
                icon="i-lucide-send"
                :loading="commands.release.pending"
                :label="t('huvela.performance.cycles.release_ready', { count: view.counts.ready ?? 0 })"
                @click="releaseAll"
              />
            </div>
            <HuvelaRegion
              :query="reviews"
              :empty="{ icon: 'i-lucide-users', title: t('huvela.performance.cycles.no_reviews.title'), description: t('huvela.performance.cycles.no_reviews.description') }"
            >
              <template #default="{ data: rows }">
                <HuvelaTable
                  :data="rows"
                  :caption="t('huvela.performance.cycles.reviews_heading')"
                >
                  <template #table>
                    <UTable
                      :data="[...rows]"
                      :columns="columns"
                      :caption="t('huvela.performance.cycles.reviews_heading')"
                    >
                      <template #displayName-cell="{ row }">
                        <NuxtLink
                          :to="`/huvela/performance/reviews/${row.original.id}`"
                          class="font-medium text-highlighted hover:underline"
                        >
                          {{ row.original.displayName }}
                        </NuxtLink>
                      </template>
                      <template #reviewingManager-cell="{ row }">
                        {{ managerOf(row.original) }}
                      </template>
                      <template #anchor-cell="{ row }">
                        {{ anchorOf(row.original) }}
                      </template>
                      <template #state-cell="{ row }">
                        <span class="flex flex-wrap gap-1">
                          <UBadge
                            color="neutral"
                            variant="subtle"
                            :label="row.original.state ? t(`huvela.performance.review_states.${row.original.state}`) : '—'"
                          />
                          <UBadge
                            v-for="flag in row.original.flags"
                            :key="flag"
                            color="warning"
                            variant="subtle"
                            icon="i-lucide-flag"
                            :label="t(`huvela.performance.flags.${flag}`)"
                          />
                        </span>
                      </template>
                      <template #forms-cell="{ row }">
                        {{ formsOf(row.original) }}
                      </template>
                    </UTable>
                  </template>
                  <template #card="{ row }">
                    <NuxtLink
                      :to="`/huvela/performance/reviews/${row.id}`"
                      class="flex min-h-16 flex-col gap-1 py-3"
                    >
                      <span class="font-medium text-highlighted">{{ row.displayName }}</span>
                      <span class="text-sm text-muted">{{ row.state ? t(`huvela.performance.review_states.${row.state}`) : '—' }} · {{ managerOf(row) }}</span>
                      <span class="text-sm text-muted">{{ formsOf(row) }}</span>
                      <span
                        v-if="row.anchor"
                        class="text-sm text-muted"
                      >{{ anchorOf(row) }}</span>
                    </NuxtLink>
                  </template>
                </HuvelaTable>
              </template>
            </HuvelaRegion>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
