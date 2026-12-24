<script setup lang="ts">
/**
 * The Person Record's "as of" date, in the record header: an `AsOfScrubber` with a tick on each of
 * the Person's Movements. On another day than today a banner says which date the record is read at,
 * with a way back to today, and the header shows each relationship's status, assignment and work
 * setting on that day.
 *
 * It reads the career history in HR's view, which the frame shows only to a viewer who may open
 * the History tab: everything it draws is what that viewer may see today about the date, and a
 * fact group the viewer may not read stays a placeholder. It holds no URL logic: the frame keeps
 * the date in `?asOf=` and passes it to the tabs that follow it.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../../kernel/time';
import { AsOfScrubber, tickRange, useAsOfScrubberCopy } from '../../../../kernel/visual';
import { factsOn, firstDay, movementTicks } from './as-of';
import { useCareerHistory } from './queries';

const props = defineProps<{
  personId: string;
  /** The reader's date. */
  today: string;
}>();

/** The date read, or `null` for today. */
const asOf = defineModel<string | null>({ required: true });

const { t, locale } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.people.movements_history.as_of';
const scrubberCopy = useAsOfScrubberCopy();
const copy = computed(() => ({ ...scrubberCopy.value, label: t(`${KEY}.label`) }));

const history = useCareerHistory(() => ({ view: 'hr', personId: props.personId }));
const ticks = computed(() => (history.data ? movementTicks(history.data, t) : []));
const range = computed(() => {
  const limits = tickRange(ticks.value, props.today);
  const start = history.data ? firstDay(history.data) : null;
  return { min: start && start < limits.min ? start : limits.min, max: limits.max };
});
const date = computed<string>({
  get: () => asOf.value ?? props.today,
  set: (value) => {
    asOf.value = value === props.today ? null : value;
  },
});
function backToToday(): void {
  asOf.value = null;
}
const relationships = computed(() => (history.data && asOf.value ? factsOn(history.data, asOf.value, t, locale.value) : []));
</script>

<template>
  <div
    v-if="history.status === 'ready' || history.status === 'empty'"
    class="flex flex-col gap-4"
  >
    <AsOfScrubber
      v-model="date"
      class="w-full max-w-3xl"
      :ticks="ticks"
      :min="range.min"
      :max="range.max"
      :today="today"
      :copy="copy"
      :locale="locale"
    />
    <UAlert
      v-if="asOf"
      color="info"
      variant="subtle"
      icon="i-lucide-history"
      role="status"
      :title="t(`${KEY}.banner.title`, { date: format.date(asOf) })"
      :description="t(`${KEY}.banner.description`)"
    >
      <template #actions>
        <UButton
          :label="t(`${KEY}.banner.today`)"
          icon="i-lucide-calendar-check"
          color="neutral"
          variant="outline"
          @click="backToToday"
        />
      </template>
    </UAlert>
    <div
      v-if="asOf"
      class="flex flex-col gap-3"
    >
      <p
        v-if="relationships.length === 0"
        class="text-sm text-muted"
      >
        {{ t(`${KEY}.none_on`, { date: format.date(asOf) }) }}
      </p>
      <section
        v-for="relationship in relationships"
        :key="relationship.relationshipId"
        class="flex flex-col gap-2 rounded-md border border-default p-4"
        :aria-label="relationship.legalEntity"
      >
        <p class="text-sm font-medium text-highlighted">
          {{ relationship.legalEntity }} · {{ t(`huvela.people.relationships_core.kinds.${relationship.kind}`) }}
        </p>
        <dl class="grid grid-cols-1 gap-2 @3xl:grid-cols-3">
          <div
            v-for="fact in relationship.facts"
            :key="fact.code"
            class="flex flex-col"
          >
            <dt class="text-sm text-muted">
              {{ fact.label }}
            </dt>
            <dd
              v-if="fact.value !== null"
              class="text-sm text-default"
            >
              {{ fact.value }}
            </dd>
            <dd
              v-else
              class="flex items-center gap-1 text-sm text-muted"
            >
              <UIcon
                name="i-lucide-eye-off"
                class="size-4"
                aria-hidden="true"
              />
              {{ t('huvela.people.movements_history.lanes.hidden') }}
              <span class="sr-only">{{ t('huvela.people.movements_history.lanes.hidden_reason') }}</span>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
  <USkeleton
    v-else-if="history.status === 'loading'"
    class="h-12 w-full max-w-3xl"
  />
</template>
