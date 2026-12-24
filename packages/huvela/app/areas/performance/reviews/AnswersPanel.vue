<script setup lang="ts">
/**
 * One rater's answers to a review form, read-only: per section, each item with the point and its
 * label, "not applicable" in words, and the comments. A rater who could not answer (no user
 * account) is said so instead.
 *
 * @example
 * <AnswersPanel :title="t('…')" :block="review.selfAnswers" />
 */
import { localized } from './form-model';
import type { AnswerBlock, AnswerValue, FormItem } from './types';

defineProps<{ title: string; block: AnswerBlock }>();

const { t, locale } = useI18n();
const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);

function shown(item: FormItem, value: AnswerValue | undefined): string {
  if (value === undefined || value === null || value === '') return t('huvela.performance.answers.none');
  if (value === 'not_applicable') return t('huvela.performance.form.not_applicable');
  if (typeof value === 'number') {
    const point = item.points.find(entry => entry.value === value);
    return point ? `${value} · ${text(point.label)}` : String(value);
  }
  return Array.isArray(value) ? value.join(', ') : String(value);
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <h3 class="font-heading text-base font-semibold text-highlighted">
      {{ title }}
    </h3>
    <p
      v-if="block.state === 'not_available'"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.answers.not_available') }}
    </p>
    <p
      v-else-if="!block.answers"
      class="text-sm text-muted"
    >
      {{ t(`huvela.performance.rater_states.${block.state}`) }}
    </p>
    <template v-else>
      <div
        v-for="section in block.form.sections"
        :key="section.id"
        class="flex flex-col gap-2"
      >
        <h4 class="text-sm font-medium text-highlighted">
          {{ text(section.title) }}
        </h4>
        <dl class="flex flex-col gap-2">
          <div
            v-for="item in section.items"
            :key="item.id"
            class="flex flex-col"
          >
            <dt class="text-sm text-muted">
              {{ text(item.text) }}
            </dt>
            <dd class="whitespace-pre-line text-sm text-default">
              {{ shown(item, block.answers[item.id]) }}
              <span
                v-if="item.comment && block.answers[item.comment.itemId]"
                class="block text-muted"
              >
                {{ block.answers[item.comment.itemId] }}
              </span>
            </dd>
          </div>
        </dl>
      </div>
    </template>
  </section>
</template>
