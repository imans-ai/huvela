<script setup lang="ts">
/**
 * The compensation panel of the Movement form for a hire, a job change, a pay change and a
 * transfer: the proposal as the form holds it, against the range that applies once it holds. A
 * range bar (minimum, midpoint, maximum, the Steps as ticks, the proposed Reference Pay at
 * full-time equivalent as the dot) and the same figures as text below it (range, pay before and
 * after, Range Position, compa-ratio, increase), then the review's warnings. It warns and never
 * stops the Movement; the same warnings reach the consequence panel from the server.
 *
 * Shown only to a viewer with `huvela.compensation.view`; a viewer whose Grant does not cover pay on
 * the person sees that the figures are hidden. Asked again, debounced, when the form changes; a
 * late answer to an older question is dropped. Props as every Movement panel.
 */
import { useDebounceFn } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { RangeBar } from '../../../kernel/visual';
import { type MeasuredPay, type PayProposalPanel, type RangeFound, formatMoney, percentOf } from './model';

interface ReviewInput {
  relationshipId: string;
  type: string;
  effectiveDate: string;
  reasonCode: string | null;
  changes: Record<string, unknown>;
}

const props = defineProps<{
  relationshipId: string;
  personId: string;
  legalEntityId: string;
  type: string;
  effectiveDate: string;
  reasonCode: string | null;
  changes: Readonly<Record<string, unknown>>;
}>();

const { t, locale } = useI18n();
const session = useImansSession();
const allowed = computed(() => session.can('huvela.compensation.view'));

const read = useHuvelaCommand<ReviewInput, PayProposalPanel>('POST', '/api/huvela/ui/compensation/pay-review');
const answer = ref<PayProposalPanel | null>(null);
const failed = ref(false);
let asked = 0;

async function ask() {
  if (!allowed.value) return;
  const question = ++asked;
  const result = await read.run({
    relationshipId: props.relationshipId,
    type: props.type,
    effectiveDate: props.effectiveDate,
    reasonCode: props.reasonCode,
    changes: { ...props.changes },
  });
  if (question !== asked) return;
  failed.value = result === undefined;
  answer.value = result ?? answer.value;
}

const askSoon = useDebounceFn(ask, 400);
watch(() => [props.type, props.effectiveDate, props.reasonCode, props.changes] as const, () => {
  void askSoon();
}, { deep: true, immediate: true });

const shown = computed(() => {
  const value = answer.value;
  return value && value.visibility === 'shown' ? value : null;
});
const range = computed<RangeFound | null>(() => {
  const found = shown.value?.range;
  return found && found.status === 'found' ? found : null;
});
const money = (amount: string) => formatMoney(amount, range.value?.currency ?? 'BRL', locale.value);
const valueLabel = computed(() => {
  const after = shown.value?.after;
  if (!after || !range.value) return t('huvela.compensation.structures.review.no_value');
  const step = after.position.stepCode ?? range.value.step;
  return step
    ? t('huvela.compensation.structures.review.value_step', { pay: money(after.referencePay), step })
    : money(after.referencePay);
});

function positionLine(measured: MeasuredPay | null): string {
  if (!measured) return '—';
  const position = percentOf(measured.position.rangePosition);
  const compa = percentOf(measured.position.compaRatio);
  return t('huvela.compensation.structures.review.position_line', {
    pay: money(measured.referencePay),
    position: position === null ? '—' : `${position}%`,
    compa: compa === null ? '—' : `${compa}%`,
  });
}

const increase = computed(() => percentOf(shown.value?.increase ?? null));
const message = computed(() => {
  const value = shown.value;
  if (!value) return null;
  if (value.status === 'no_range' && value.range.status === 'none') return t(`huvela.compensation.structures.review.no_range.${value.range.reason}`);
  if (value.status !== 'reviewed') return t(`huvela.compensation.structures.review.status.${value.status}`);
  return null;
});
</script>

<template>
  <section
    v-if="allowed"
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-busy="read.pending"
  >
    <h3 class="font-medium text-highlighted">
      {{ t('huvela.compensation.structures.review.title') }}
    </h3>
    <p
      v-if="answer?.visibility === 'hidden'"
      class="text-sm text-muted"
    >
      {{ t('huvela.compensation.structures.review.hidden') }}
    </p>
    <p
      v-else-if="failed && !answer"
      role="alert"
      class="text-sm text-error"
    >
      {{ read.message ?? t('huvela.compensation.structures.review.unavailable') }}
    </p>
    <p
      v-else-if="!shown"
      class="text-sm text-muted"
    >
      {{ t('huvela.compensation.structures.review.loading') }}
    </p>
    <template v-else>
      <template v-if="range">
        <RangeBar
          :min="Number(range.min)"
          :mid="Number(range.midpoint)"
          :max="Number(range.max)"
          :steps="range.steps.map((step) => Number(step.value))"
          :value="shown.after ? Number(shown.after.referencePay) : null"
          :value-label="valueLabel"
          :label="t('huvela.compensation.structures.review.bar_label', { grade: range.grade.name })"
          :scale-labels="{ min: money(range.min), mid: money(range.midpoint), max: money(range.max) }"
        />
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt class="text-muted">
            {{ t('huvela.compensation.structures.review.range') }}
          </dt>
          <dd class="text-default">
            {{ t('huvela.compensation.structures.review.range_line', { grade: `${range.grade.code} · ${range.grade.name}`, structure: range.structureName, basis: t(`huvela.compensation.structures.bases.${range.basis}`) }) }}
            <span v-if="range.gradeOverridden">
              {{ t('huvela.compensation.structures.review.grade_overridden') }}
            </span>
          </dd>
          <template v-if="shown.before">
            <dt class="text-muted">
              {{ t('huvela.compensation.structures.review.before') }}
            </dt>
            <dd class="text-default tabular-nums">
              {{ positionLine(shown.before) }}
            </dd>
          </template>
          <dt class="text-muted">
            {{ t('huvela.compensation.structures.review.after') }}
          </dt>
          <dd class="text-default tabular-nums">
            {{ positionLine(shown.after) }}
          </dd>
          <template v-if="increase !== null">
            <dt class="text-muted">
              {{ t('huvela.compensation.structures.review.increase') }}
            </dt>
            <dd class="text-default tabular-nums">
              {{ `${increase}%` }}
            </dd>
          </template>
        </dl>
        <p
          v-if="shown.rangeBefore"
          class="text-sm text-muted"
        >
          {{ shown.rangeBefore.status === 'found'
            ? t('huvela.compensation.structures.review.range_changed', { grade: shown.rangeBefore.grade.name })
            : t('huvela.compensation.structures.review.range_new') }}
        </p>
        <p class="text-xs text-muted">
          {{ t('huvela.compensation.structures.review.fte_note') }}
        </p>
      </template>
      <p
        v-if="message"
        class="text-sm text-muted"
      >
        {{ message }}
      </p>
      <ul
        v-if="shown.warnings.length > 0"
        class="flex flex-col gap-2"
        :aria-label="t('huvela.compensation.structures.review.warnings_label')"
      >
        <li
          v-for="(warning, index) in shown.warnings"
          :key="`${warning.code}:${index}`"
          class="flex items-start gap-2 text-sm text-default"
        >
          <UIcon
            name="i-lucide-triangle-alert"
            class="mt-0.5 size-4 shrink-0 text-warning"
          />
          <span>{{ t(warning.labelKey, { ...warning.params }) }}</span>
        </li>
      </ul>
      <p
        v-else-if="shown.status === 'reviewed'"
        class="flex items-center gap-2 text-sm text-default"
      >
        <UIcon
          name="i-lucide-circle-check"
          class="size-4 shrink-0 text-success"
        />
        {{ t('huvela.compensation.structures.review.no_warnings') }}
      </p>
      <p class="text-xs text-muted">
        {{ t('huvela.compensation.structures.review.never_blocks') }}
      </p>
    </template>
  </section>
</template>
