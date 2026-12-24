<script setup lang="ts">
/**
 * The Result Document of a released review: the summary first
 * (Final Rating and Conclusion), then one section per expandable block with each item's answers by
 * Relation, the expected level beside a competency, and "not applicable" said in words. No table,
 * so nothing is wider than a phone. It never shows the Computed Value.
 *
 * @example
 * <ResultDocument :content="review.result.content" />
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { localized } from './form-model';
import type { ReleasedAnswer, ReleasedContent } from './types';
import ReviewGoals from './ReviewGoals.vue';

const props = defineProps<{ content: ReleasedContent }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);

const sections = computed(() => props.content.sections.map(section => ({ label: text(section.title), value: section.id, section })));

function answerText(answer: ReleasedAnswer): string {
  if (answer.notApplicable) return t('huvela.performance.form.not_applicable');
  if (answer.point === null) return answer.text ?? '';
  return `${answer.point} · ${text(answer.label)}`;
}
</script>

<template>
  <article class="flex flex-col gap-6">
    <header class="flex flex-col gap-1">
      <h2 class="font-heading text-lg font-semibold text-highlighted">
        {{ text(content.templateName) }}
      </h2>
      <p class="text-sm text-muted">
        {{ content.cycleName }} · {{ t('huvela.performance.result.period', { from: format.date(content.period.from), to: format.date(content.period.to) }) }}
      </p>
    </header>

    <dl class="grid grid-cols-1 gap-4 rounded-md border border-default bg-default p-4">
      <div v-if="content.finalRating">
        <dt class="text-sm text-muted">
          {{ t('huvela.performance.result.final_rating') }}
        </dt>
        <dd class="font-heading text-lg font-medium text-highlighted">
          {{ text(content.finalRating.name) }}
        </dd>
      </div>
      <div>
        <dt class="text-sm text-muted">
          {{ t('huvela.performance.result.conclusion') }}
        </dt>
        <dd class="whitespace-pre-line text-default">
          {{ content.conclusion.summary }}
        </dd>
      </div>
      <div v-if="content.reviewingManager">
        <dt class="text-sm text-muted">
          {{ t('huvela.performance.result.reviewing_manager') }}
        </dt>
        <dd class="text-default">
          {{ content.reviewingManager }}
        </dd>
      </div>
    </dl>
    <p
      v-if="content.selfNotAvailable"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.result.self_not_available') }}
    </p>

    <ReviewGoals
      v-if="content.goals"
      :snapshot="content.goals"
    />
    <UAccordion
      type="multiple"
      :items="sections"
    >
      <template #body="{ item }">
        <p
          v-if="item.section.label"
          class="mb-3 text-sm text-default"
        >
          {{ t('huvela.performance.result.section_label', { label: text(item.section.label.name) }) }}
        </p>
        <ul
          role="list"
          class="flex flex-col gap-3"
        >
          <li
            v-for="entry in item.section.items"
            :key="entry.id"
            class="flex flex-col gap-1"
          >
            <span class="font-medium text-highlighted">{{ text(entry.text) }}</span>
            <span
              v-if="entry.competency"
              class="text-xs text-muted"
            >
              {{ t('huvela.performance.form.expected_level', { level: entry.competency.expectedLevel }) }}
            </span>
            <span
              v-for="relation in content.relations"
              :key="relation"
              class="text-sm text-default"
            >
              <template v-if="entry.answers[relation]">
                {{ t(`huvela.performance.relations.${relation}`) }}: {{ answerText(entry.answers[relation]!) }}
                <span
                  v-if="entry.answers[relation]!.point !== null && entry.answers[relation]!.text"
                  class="block whitespace-pre-line text-muted"
                >
                  {{ entry.answers[relation]!.text }}
                </span>
              </template>
            </span>
          </li>
        </ul>
      </template>
    </UAccordion>
  </article>
</template>
