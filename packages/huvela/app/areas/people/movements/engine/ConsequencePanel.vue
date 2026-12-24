<script setup lang="ts">
/**
 * The Movement form's consequence panel: what the Movement as the form holds it would do, kept up
 * to date while the fields change (the form asks the server, debounced). It is not a stepper: the
 * fact groups are filled in any order, and the panel only reads them.
 *
 * - Before and after per fact group (`DiffPane`): a change is a pattern, an icon and text.
 * - What stops it (errors, each a button that takes the form to its field) and the country's
 *   warnings; the readiness: whether the country's rules are checked, the Acceptances, documents
 *   and deadlines it brings.
 * - The closed periods a retroactive Movement touches (each a Period Impact once applied).
 * - Who would decide it, resolved today: the route as a stage track with the named approvers
 *   (`RouteTrack`).
 *
 * It writes nothing: the form's save and send still go through the Movement commands, with their
 * approval and audit.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { DiffPane } from '../../../../kernel/visual';
import RouteTrack from './RouteTrack.vue';
import { type Finding, type MovementConsequence, consequenceDiff, findingTarget } from './types';

const props = withDefaults(defineProps<{
  consequence: MovementConsequence | null;
  /** A newer answer is on its way. */
  updating?: boolean;
  /** Why the last answer failed, translated. */
  error?: string | null;
}>(), {
  updating: false,
  error: null,
});

const emit = defineEmits<{ focusFinding: [finding: Finding] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.people.movements_engine.consequence';

const groups = computed(() => (props.consequence ? consequenceDiff(props.consequence.groupsView, { t, date: date => format.date(date) }) : []));
const errors = computed(() => props.consequence?.findings.filter(finding => finding.severity === 'error') ?? []);
const warnings = computed(() => props.consequence?.findings.filter(finding => finding.severity === 'warning') ?? []);
const review = computed(() => props.consequence?.review ?? null);
const readiness = computed(() => {
  if (!props.consequence) return null;
  if (props.consequence.recordsOnly || review.value?.statutory === 'unsupported') return 'records_only';
  return review.value?.statutory === 'supported' ? 'supported' : 'partial';
});
const approvers = computed(() => props.consequence?.approvers ?? null);
const lastDay = (to: string) => {
  const date = new Date(`${to}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-md border border-default p-4"
    :aria-label="t(`${KEY}.title`)"
  >
    <div class="flex items-center justify-between gap-2">
      <h3 class="font-medium text-highlighted">
        {{ t(`${KEY}.title`) }}
      </h3>
      <span
        class="flex items-center gap-1 text-xs text-muted"
        aria-live="polite"
      >
        <UIcon
          v-if="updating"
          name="i-lucide-loader-circle"
          class="size-4 motion-safe:animate-spin"
          aria-hidden="true"
        />
        {{ updating ? t(`${KEY}.updating`) : '' }}
      </span>
    </div>

    <p
      v-if="error"
      role="alert"
      class="text-sm text-error"
    >
      {{ error }}
    </p>
    <p
      v-else-if="!consequence"
      class="text-sm text-muted"
    >
      {{ t(`${KEY}.waiting`) }}
    </p>

    <template v-if="consequence">
      <div
        v-if="errors.length > 0"
        class="flex flex-col gap-2"
      >
        <h4 class="text-sm font-medium text-highlighted">
          {{ t(`${KEY}.blocking`, { count: errors.length }, errors.length) }}
        </h4>
        <ul class="flex flex-col gap-1">
          <li
            v-for="(finding, index) in errors"
            :key="`e${index}`"
          >
            <UButton
              v-if="findingTarget(finding)"
              color="error"
              variant="link"
              icon="i-lucide-circle-alert"
              class="text-start"
              :label="t(finding.labelKey, { ...finding.params })"
              @click="emit('focusFinding', finding)"
            />
            <span
              v-else
              class="flex items-start gap-2 text-sm text-error"
            >
              <UIcon
                name="i-lucide-circle-alert"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ t(finding.labelKey, { ...finding.params }) }}
            </span>
          </li>
        </ul>
      </div>

      <div class="flex flex-col gap-2">
        <h4 class="text-sm font-medium text-highlighted">
          {{ t(`${KEY}.changes`) }}
        </h4>
        <DiffPane
          v-if="groups.length > 0"
          :groups="groups"
        />
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.no_changes`) }}
        </p>
        <p
          v-if="consequence.retroactive"
          class="flex items-start gap-2 text-sm text-warning"
        >
          <UIcon
            name="i-lucide-history"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ t('huvela.people.movements_engine.form.retroactive') }}
        </p>
      </div>

      <div class="flex flex-col gap-2">
        <h4 class="text-sm font-medium text-highlighted">
          {{ t(`${KEY}.country`) }}
        </h4>
        <ul
          v-if="warnings.length > 0"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="(finding, index) in warnings"
            :key="`w${index}`"
            class="flex items-start gap-2 text-warning"
          >
            <UIcon
              name="i-lucide-triangle-alert"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t(finding.labelKey, { ...finding.params }) }}
          </li>
        </ul>
        <p class="flex items-start gap-2 text-sm text-muted">
          <UIcon
            :name="readiness === 'supported' ? 'i-lucide-shield-check' : 'i-lucide-shield'"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ t(`${KEY}.readiness.${readiness ?? 'partial'}`) }}
        </p>
        <ul
          v-if="review && (review.acceptances.length > 0 || review.documents.length > 0 || review.deadlines.length > 0)"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="item in review.acceptances"
            :key="`a${item.code}`"
          >
            {{ t('huvela.people.movements_engine.review.acceptance', { name: t(item.labelKey) }) }}
          </li>
          <li
            v-for="item in review.documents"
            :key="`d${item.type}`"
          >
            {{ t('huvela.people.movements_engine.review.document', { name: t(item.labelKey) }) }}
          </li>
          <li
            v-for="item in review.deadlines"
            :key="`l${item.code}`"
          >
            {{ t('huvela.people.movements_engine.review.deadline', { name: t(item.labelKey), date: format.date(item.due) }) }}
          </li>
        </ul>
      </div>

      <div
        v-if="consequence.retroactive"
        class="flex flex-col gap-2"
      >
        <h4 class="text-sm font-medium text-highlighted">
          {{ t(`${KEY}.periods`) }}
        </h4>
        <ul
          v-if="consequence.periodImpacts.length > 0"
          class="flex flex-col gap-1 text-sm"
        >
          <li
            v-for="impact in consequence.periodImpacts"
            :key="impact.lockId"
            class="flex items-start gap-2"
          >
            <UIcon
              name="i-lucide-lock"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span>
              {{ t(`${KEY}.period`, { from: format.date(impact.from), to: format.date(lastDay(impact.to)) }) }}
              <span class="text-muted">· {{ impact.owner }}</span>
            </span>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.no_periods`) }}
        </p>
      </div>

      <div class="flex flex-col gap-2">
        <h4 class="text-sm font-medium text-highlighted">
          {{ t(`${KEY}.approvers`) }}
        </h4>
        <RouteTrack
          v-if="approvers && approvers.stages.length > 0"
          :route="approvers"
        />
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.no_route`) }}
        </p>
      </div>
    </template>

    <p class="flex flex-wrap items-center gap-1 border-t border-default pt-3 text-xs text-muted">
      <UKbd value="meta" />
      <UKbd value="enter" />
      <span>{{ t(`${KEY}.shortcut`) }}</span>
    </p>
  </section>
</template>
