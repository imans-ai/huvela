<script setup lang="ts">
/**
 * The Development Plan section of For me › Growth (`/huvela/me/growth`): the viewer's active plan
 * with its progress in words, a plan their manager drafted that waits for their acceptance, or the
 * first action ("Start a plan"). Each row opens `/huvela/me/growth/plan`. Rows of at least 64px,
 * one column, no table.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useMyPlan } from './queries';

const { t } = useI18n();
const mine = useMyPlan();

const ROW = 'group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors';
const PAGE = '/huvela/me/growth/plan';

const plans = computed(() => [mine.data?.draft, mine.data?.active].filter(plan => plan !== null && plan !== undefined));
</script>

<template>
  <section
    class="flex flex-col gap-3"
    aria-labelledby="me-growth-development"
  >
    <h2
      id="me-growth-development"
      class="font-heading text-lg font-semibold text-highlighted"
    >
      {{ t('huvela.performance.development.section.heading') }}
    </h2>
    <HuvelaRegion :query="mine">
      <template #default>
        <div
          v-if="plans.length === 0"
          class="flex flex-col items-start gap-3"
        >
          <p class="text-sm text-muted">
            {{ t('huvela.performance.development.section.empty') }}
          </p>
          <UButton
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            :to="PAGE"
            :label="t('huvela.performance.development.draft.start')"
          />
        </div>
        <ul
          v-else
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="plan in plans"
            :key="plan.id"
          >
            <NuxtLink
              :to="PAGE"
              :class="ROW"
            >
              <UIcon
                :name="plan.state === 'draft' ? 'i-lucide-mail-question' : 'i-lucide-trending-up'"
                class="size-6 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block font-heading text-base font-medium text-highlighted">
                  {{ plan.title }}
                </span>
                <span class="mt-1 block text-sm text-muted">
                  <template v-if="plan.state === 'draft'">
                    {{ t('huvela.performance.development.section.awaiting_you', { name: plan.drafter.displayName ?? '—' }) }}
                  </template>
                  <template v-else>
                    {{ t('huvela.performance.development.plan.progress', { done: plan.progress.done, total: plan.progress.total }, plan.progress.total) }}<template v-if="plan.progress.overdue > 0">
                      · {{ t('huvela.performance.development.plan.overdue', { count: plan.progress.overdue }, plan.progress.overdue) }}
                    </template>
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
</template>
