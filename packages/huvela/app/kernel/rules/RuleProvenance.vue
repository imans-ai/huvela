<script setup lang="ts">
/**
 * Where a Rule Parameter's value came from (ADR 0005), as a layer ladder: the statutory floor,
 * Collective Agreements, Company Policies and individual agreements, each layer with the values it
 * offered, their legal basis, pin, period and the limits the law put on them. The winning layer is
 * marked by its place on the ladder, a label and an icon (never colour alone), and a sentence says
 * in words how the winner's value compares with the floor. A payroll analyst reads it to explain a
 * result; it shows any `Resolution` the rules routes answer.
 *
 * The ladder is its own list twin: an ordered list, one item per layer, rising from the floor from
 * `@3xl` and stacked vertically below it.
 */
import { useTimeFormat } from '../time';
import { type Ladder, type LadderLayer, LADDER_LAYERS, ladder } from './ladder';
import { type Candidate, type Resolution, type RuleValue, statusColor, valueCopy } from './types';

const props = defineProps<{ resolution: Resolution }>();

const { t } = useI18n();
const format = useTimeFormat();

const steps = computed<Ladder>(() => ladder(props.resolution));

const written = (value: RuleValue | null) => {
  if (value === null) return t('huvela.rules.provenance.untyped');
  const copy = valueCopy(value, props.resolution.unit);
  return t(copy.key, copy.params, copy.plural);
};

/** A difference in the parameter's unit; a rate's in percentage points. */
const gap = (value: RuleValue) => {
  if (props.resolution.unit === 'fraction') {
    const points = valueCopy(value, 'fraction').params.value ?? '';
    return t('huvela.rules.ladder.points', { value: points }, Number(points));
  }
  return written(value);
};

const layerLabel = (layer: LadderLayer) => t(`huvela.rules.ladder.layers.${layer.source}`);

const originLine = (candidate: Candidate) => {
  const { pin, label, reference } = candidate.origin;
  const parts = [label, reference];
  if (pin) parts.push(t('huvela.rules.provenance.pin', { dataset: t(candidate.origin.labelKey), version: pin.version, release: pin.release }));
  return parts.filter(Boolean).join(' · ');
};

const period = (candidate: Candidate) => (candidate.validTo
  ? t('huvela.rules.provenance.between', { from: format.date(candidate.validFrom), until: format.date(candidate.validTo) })
  : t('huvela.rules.provenance.from', { from: format.date(candidate.validFrom) }));

/** What an empty layer says: a per-person layer is not read when the page asks for a Legal Entity. */
const emptyLine = (layer: LadderLayer) => {
  const perPerson = layer.source === 'collective_agreement' || layer.source === 'individual_agreement';
  return t(perPerson && props.resolution.relationshipId === null ? 'huvela.rules.ladder.per_person' : 'huvela.rules.ladder.empty');
};

/** The winner on the ladder, and how its value compares with the law, in words. */
const winnerLine = computed(() => {
  const winner = steps.value.winner;
  if (!winner) return null;
  return t('huvela.rules.ladder.winner_line', { layer: t(`huvela.rules.ladder.layers.${winner.source}`), position: winner.position, total: LADDER_LAYERS.length });
});

const explanation = computed(() => {
  const { winner, explanation: why } = steps.value;
  if (!winner || !why) return null;
  const source = t(`huvela.rules.ladder.layers.${winner.source}`);
  const value = written(winner.candidate.value);
  switch (why.kind) {
    case 'statutory':
      return t('huvela.rules.ladder.explain.statutory', { value });
    case 'improves':
      return t(`huvela.rules.ladder.explain.improves_${why.bound}`, { source, value, difference: gap(why.difference), limit: written(why.limit), reference: why.reference });
    case 'at_limit':
      return t(`huvela.rules.ladder.explain.at_${why.bound}`, { source, value, reference: why.reference });
    case 'same_as_law':
      return t('huvela.rules.ladder.explain.same_as_law', { source, value });
    case 'differs_from_law':
      return t('huvela.rules.ladder.explain.differs_from_law', { source, value, statutory: written(why.statutory) });
    case 'no_law':
      return t('huvela.rules.ladder.explain.no_law', { source, value });
    default:
      return null;
  }
});

/** The rise of each layer from `@3xl`: the floor lowest, so the list reads as a ladder. */
const RISE: Readonly<Record<number, string>> = {
  1: '@3xl:mt-12',
  2: '@3xl:mt-8',
  3: '@3xl:mt-4',
  4: '@3xl:mt-0',
};

const asOf = computed(() => {
  const date = format.date(props.resolution.date);
  return props.resolution.asKnownAt
    ? t('huvela.rules.provenance.as_known_at', { date, instant: format.instant(props.resolution.asKnownAt) })
    : t('huvela.rules.provenance.on', { date });
});
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t(resolution.parameter.labelKey)"
      :description="asOf"
      :level="3"
    />
    <div class="flex flex-wrap items-center gap-4">
      <span class="text-2xl font-semibold text-highlighted">
        {{ resolution.value === null ? t('huvela.rules.provenance.no_value') : written(resolution.value) }}
      </span>
      <UBadge
        :label="t(`huvela.rules.statuses.${resolution.status}`)"
        :color="statusColor(resolution.status)"
        variant="subtle"
      />
      <UBadge
        v-if="resolution.parameter.example"
        :label="t('huvela.rules.parameters.example')"
        color="neutral"
        variant="outline"
      />
    </div>
    <div
      v-if="winnerLine"
      class="mt-2 flex flex-col gap-1 text-sm"
    >
      <p class="font-medium text-highlighted">
        {{ winnerLine }}
      </p>
      <p v-if="explanation">
        {{ explanation }}
      </p>
    </div>
    <UAlert
      v-if="resolution.reasonKey"
      class="mt-4"
      :color="statusColor(resolution.status)"
      variant="subtle"
      icon="i-lucide-info"
      :title="t(resolution.reasonKey, { release: resolution.stale?.release ?? '', date: resolution.stale ? format.date(resolution.stale.coverageUntil) : '' })"
    />
    <div class="@container mt-4">
      <ol
        class="grid grid-cols-1 gap-3 @3xl:grid-cols-4"
        :aria-label="t('huvela.rules.ladder.title')"
      >
        <li
          v-for="layer in steps.layers"
          :key="layer.source"
          :class="[RISE[layer.position], layer.winner ? 'border-2 border-primary' : 'border border-default']"
          class="flex flex-col gap-3 rounded-md p-3"
          :aria-current="layer.winner ? 'true' : undefined"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-col">
              <span class="text-xs text-muted">{{ t('huvela.rules.ladder.position', { position: layer.position, total: LADDER_LAYERS.length }) }}</span>
              <span class="font-medium text-highlighted">{{ layerLabel(layer) }}</span>
            </div>
            <UBadge
              v-if="layer.winner"
              :label="t('huvela.rules.provenance.applied')"
              icon="i-lucide-check"
              color="primary"
              variant="subtle"
            />
          </div>
          <ul
            v-if="layer.steps.length > 0"
            class="flex flex-col gap-3"
          >
            <li
              v-for="step in layer.steps"
              :key="step.candidate.id"
              class="flex flex-col gap-1 text-sm"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="text-lg"
                  :class="step.winner ? 'font-semibold text-highlighted' : 'text-default'"
                >
                  {{ written(step.candidate.value) }}
                </span>
                <UBadge
                  v-if="step.conflicted"
                  :label="t('huvela.rules.statuses.conflict')"
                  icon="i-lucide-triangle-alert"
                  color="error"
                  variant="subtle"
                />
                <span
                  v-if="step.winner"
                  class="sr-only"
                >{{ t('huvela.rules.provenance.applied') }}</span>
              </div>
              <span
                v-if="originLine(step.candidate)"
                class="text-muted"
              >{{ originLine(step.candidate) }}</span>
              <span class="text-muted">{{ period(step.candidate) }}</span>
              <ul
                v-if="step.checks.length > 0"
                class="flex flex-col gap-1"
                :aria-label="t('huvela.rules.provenance.columns.limits')"
              >
                <li
                  v-for="check in step.checks"
                  :key="`${check.bound}:${check.reference}`"
                  class="flex items-start gap-2"
                >
                  <UIcon
                    :name="check.passed ? 'i-lucide-circle-check' : 'i-lucide-circle-x'"
                    :class="check.passed ? 'text-success' : 'text-error'"
                    class="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    {{ t(`huvela.rules.provenance.${check.bound}`, { limit: written(check.limit) }) }}:
                    {{ t(check.passed ? 'huvela.rules.ladder.check_passed' : 'huvela.rules.ladder.check_failed') }}
                    <span class="text-muted">· {{ check.reference }}</span>
                  </span>
                </li>
              </ul>
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ emptyLine(layer) }}
          </p>
        </li>
      </ol>
    </div>
    <p class="mt-4 text-sm text-muted">
      {{ t('huvela.rules.provenance.pack', { pack: resolution.pack.code, release: resolution.pack.release }) }}
    </p>
  </UCard>
</template>
