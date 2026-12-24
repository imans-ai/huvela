<script setup lang="ts">
/**
 * The 1:1s section of For me › Growth (`/huvela/me/growth`): the series the viewer is in, live ones
 * first, each with the other person, the kind and the next Meeting; a proposal waiting for the
 * viewer has Accept and Decline. "Propose a 1:1" opens the form for a peer, mentor or skip-level
 * series. Rows of at least 64px, one column, no table.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useMySeries } from './queries';
import SeriesProposalActions from './SeriesProposalActions.vue';
import StartSeriesForm from './StartSeriesForm.vue';
import type { SeriesSummary } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const mine = useMySeries();
const proposing = ref(false);

const ROW = 'group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';

const live = computed(() => (mine.data ?? []).filter(row => row.state !== 'ended'));
const ended = computed(() => (mine.data ?? []).filter(row => row.state === 'ended'));

function detail(row: SeriesSummary): string {
  const kind = t(`huvela.performance.meetings.kinds.${row.kind}`);
  if (row.state === 'proposed') return `${kind} · ${row.awaitingMyAcceptance ? t('huvela.performance.meetings.list.awaiting_you') : t('huvela.performance.meetings.list.awaiting_them')}`;
  if (row.state === 'ended') return `${kind} · ${t(`huvela.performance.meetings.end_reasons.${row.endReason ?? 'ended_by_participant'}`)}`;
  if (row.nextMeeting) return `${kind} · ${t('huvela.performance.meetings.list.next', { date: format.date(row.nextMeeting.on) })}`;
  return `${kind} · ${t('huvela.performance.meetings.list.none_planned')}`;
}
</script>

<template>
  <section
    class="flex flex-col gap-3"
    aria-labelledby="me-growth-one-on-ones"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2
        id="me-growth-one-on-ones"
        class="font-heading text-lg font-semibold text-highlighted"
      >
        {{ t('huvela.performance.meetings.list.heading') }}
      </h2>
      <UButton
        icon="i-lucide-user-plus"
        color="neutral"
        variant="outline"
        :label="t('huvela.performance.meetings.list.propose')"
        @click="proposing = true"
      />
    </div>
    <HuvelaRegion
      :query="mine"
      :empty="{ icon: 'i-lucide-messages-square', title: t('huvela.performance.meetings.list.empty_title'), description: t('huvela.performance.meetings.list.empty_description') }"
    >
      <template #default>
        <p
          v-if="live.length === 0 && ended.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.performance.meetings.list.empty_description') }}
        </p>
        <ul
          v-if="live.length > 0"
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="row in live"
            :key="row.id"
            class="flex flex-col gap-2"
          >
            <NuxtLink
              :to="`/huvela/me/growth/one-on-ones/${row.id}`"
              :class="ROW"
            >
              <UIcon
                :name="row.state === 'proposed' ? 'i-lucide-mail-question' : 'i-lucide-messages-square'"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ row.counterpart.displayName }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  {{ detail(row) }}
                </span>
              </span>
              <UBadge
                v-if="row.openActionItems"
                color="neutral"
                variant="subtle"
                :label="t('huvela.performance.meetings.list.open_items', { count: row.openActionItems }, row.openActionItems)"
              />
              <UIcon
                name="i-lucide-chevron-right"
                class="size-5 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </NuxtLink>
            <SeriesProposalActions
              v-if="row.awaitingMyAcceptance"
              :series="row"
              @changed="mine.refresh()"
            />
          </li>
        </ul>
        <details
          v-if="ended.length > 0"
          class="mt-2"
        >
          <summary class="min-h-11 cursor-pointer py-2 text-sm text-muted">
            {{ t('huvela.performance.meetings.list.ended', { count: ended.length }, ended.length) }}
          </summary>
          <ul
            role="list"
            class="mt-2 grid grid-cols-1 gap-3"
          >
            <li
              v-for="row in ended"
              :key="row.id"
            >
              <NuxtLink
                :to="`/huvela/me/growth/one-on-ones/${row.id}`"
                :class="ROW"
              >
                <UIcon
                  name="i-lucide-archive"
                  class="size-6 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ row.counterpart.displayName }}
                  </span>
                  <span class="mt-1 block text-sm text-muted">
                    {{ detail(row) }}
                  </span>
                </span>
              </NuxtLink>
            </li>
          </ul>
        </details>
      </template>
    </HuvelaRegion>
    <StartSeriesForm
      v-model:open="proposing"
      @started="(id) => navigateTo(`/huvela/me/growth/one-on-ones/${id}`)"
    />
  </section>
</template>
