<script setup lang="ts">
/**
 * The form one Relation would answer on a template: its sections in order, each item with its scale
 * points and anchors, a competencies section filled with a sample competency, and which items allow
 * "not applicable" or ask for a comment. Read-only.
 *
 * @example
 * <FormPreview :form="preview.data" />
 */
import { localized } from '../reviews/form-model';
import type { FormView } from '../reviews/types';

defineProps<{ form: FormView }>();

const { t, locale } = useI18n();
const text = (value: Parameters<typeof localized>[0]) => localized(value, locale.value);
</script>

<template>
  <div class="flex flex-col gap-6">
    <section
      v-for="section in form.sections"
      :key="section.id"
      class="flex flex-col gap-3"
    >
      <h3 class="font-heading text-base font-semibold text-highlighted">
        {{ text(section.title) }}
      </h3>
      <ol class="flex flex-col gap-3">
        <li
          v-for="item in section.items"
          :key="item.id"
          class="flex flex-col gap-1 rounded-md border border-default bg-default p-3"
        >
          <span class="font-medium text-highlighted">{{ text(item.text) }}</span>
          <span
            v-if="item.points.length > 0"
            class="text-sm text-muted"
          >
            {{ item.points.map((point) => `${point.value} · ${text(point.label)}`).join(' / ') }}
          </span>
          <span
            v-else
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.templates.preview.free_text') }}
          </span>
          <span class="flex flex-wrap gap-2">
            <UBadge
              v-if="item.allowNotApplicable"
              color="neutral"
              variant="subtle"
              :label="t('huvela.performance.templates.preview.not_applicable')"
            />
            <UBadge
              v-if="item.comment"
              color="neutral"
              variant="subtle"
              :label="t('huvela.performance.templates.preview.comment_at', { point: item.comment.atOrBelow })"
            />
            <UBadge
              v-if="item.competency"
              color="neutral"
              variant="subtle"
              :label="t('huvela.performance.form.expected_level', { level: item.competency.expectedLevel })"
            />
          </span>
        </li>
      </ol>
    </section>
  </div>
</template>
