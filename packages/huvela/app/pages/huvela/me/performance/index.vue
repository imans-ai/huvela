<script setup lang="ts">
/**
 * For me › Performance (`/huvela/me/performance`): the forms the viewer has to write, then their
 * own reviews with the stage, the Final Rating once released and whether they acknowledged it.
 * Phone-first: large rows, no table.
 */
import { computed } from 'vue';
import { localized, useMyPerformanceWork, useMyReviews } from '../../../../areas/performance';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_performance' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const format = useTimeFormat();
const work = useMyPerformanceWork();
const reviews = useMyReviews();

const forms = computed(() => (work.data ?? []).filter(item => item.kind === 'form'));
const ROW = 'group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';
</script>

<template>
  <ImansPage
    id="huvela-me-performance"
    width="medium"
  >
    <section
      class="flex flex-col gap-3"
      aria-labelledby="me-performance-work"
    >
      <h2
        id="me-performance-work"
        class="font-heading text-lg font-semibold text-highlighted"
      >
        {{ t('huvela.performance.me.work_heading') }}
      </h2>
      <HuvelaRegion :query="work">
        <template #default>
          <p
            v-if="forms.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.me.nothing_to_answer') }}
          </p>
          <ul
            v-else
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="item in forms"
              :key="item.raterId ?? item.reviewId"
            >
              <NuxtLink
                :to="`/huvela/me/performance/forms/${item.raterId}`"
                :class="ROW"
              >
                <UIcon
                  name="i-lucide-clipboard-pen"
                  class="size-6 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ item.self ? t('huvela.performance.me.self_form', { cycle: item.cycleName }) : t('huvela.performance.me.form_about', { name: item.reviewee }) }}
                  </span>
                  <span class="mt-1 block text-sm text-muted">
                    {{ t(`huvela.performance.rater_states.${item.state}`) }} · {{ t('huvela.performance.me.due', { date: format.date(item.due) }) }}
                  </span>
                  <span
                    v-if="item.returnedReason"
                    class="mt-1 block text-sm text-default"
                  >
                    {{ t('huvela.performance.me.returned', { reason: item.returnedReason }) }}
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
        </template>
      </HuvelaRegion>
    </section>

    <section
      class="mt-8 flex flex-col gap-3"
      aria-labelledby="me-performance-reviews"
    >
      <h2
        id="me-performance-reviews"
        class="font-heading text-lg font-semibold text-highlighted"
      >
        {{ t('huvela.performance.me.reviews_heading') }}
      </h2>
      <HuvelaRegion
        :query="reviews"
        :empty="{ icon: 'i-lucide-star', title: t('huvela.performance.me.empty.title'), description: t('huvela.performance.me.empty.description') }"
      >
        <template #default="{ data: rows }">
          <p
            v-if="rows.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.me.empty.description') }}
          </p>
          <ul
            v-else
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="row in rows"
              :key="row.id"
            >
              <NuxtLink
                :to="`/huvela/me/performance/reviews/${row.id}`"
                :class="ROW"
              >
                <UIcon
                  :name="row.state === 'released' ? 'i-lucide-file-check' : 'i-lucide-hourglass'"
                  class="size-6 shrink-0 text-dimmed"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ row.cycleName }}
                  </span>
                  <span class="mt-1 block text-sm text-muted">
                    <template v-if="row.state === 'released' && row.finalRating">
                      {{ localized(row.finalRating.name, locale) }}
                    </template>
                    <template v-else-if="row.state === 'released'">
                      {{ t('huvela.performance.review_states.released') }}
                    </template>
                    <template v-else>
                      {{ t('huvela.performance.review.not_released') }}
                    </template>
                    <template v-if="row.acknowledgement">
                      · {{ t(`huvela.performance.acknowledgements.${row.acknowledgement}`) }}
                    </template>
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
        </template>
      </HuvelaRegion>
    </section>
  </ImansPage>
</template>
