<script setup lang="ts">
/**
 * One Audience version in words, for the page of whatever was addressed with it: its name and
 * version (and whether a newer version exists), each group as its criteria, the Persons it names
 * and what it leaves out. Persons outside the viewer's access are not named. The consumer passes
 * the version's description (`describeAudience` on the server, or `useAudienceDescription`).
 *
 * @example
 * <AudienceSummary :audience="description" />
 */
import { computed } from 'vue';
import { useI18n } from '#imports';
import { type AudienceDescription, type Criterion, criterionText } from './builder';
import { useCriterionOptions } from './queries';

const props = defineProps<{
  audience: AudienceDescription;
}>();

const { t } = useI18n();
const options = useCriterionOptions();

const describe = (criterion: Criterion): string => {
  const text = criterionText(criterion, { labels: options.value.labels, t, unknownLabel: t('huvela.audience.summary.unknown_value') });
  return text.values.length > 0 ? t('huvela.audience.summary.criterion', { kind: text.kind, values: text.values.join(', ') }) : text.kind;
};

const groupLines = (groups: AudienceDescription['groups']) => groups.map(group => (group.length === 0
  ? t('huvela.audience.summary.everyone')
  : group.map(describe).join(` ${t('huvela.audience.picker.and')} `)));

const included = computed(() => groupLines(props.audience.groups));
const excluded = computed(() => groupLines(props.audience.exclusions.groups));
const namesOf = (persons: AudienceDescription['persons']) => persons.map(person => person.name ?? t('huvela.audience.summary.outside_cover')).join(', ');
</script>

<template>
  <div class="flex flex-col gap-2 text-sm">
    <div class="flex flex-wrap items-center gap-2">
      <span
        v-if="audience.name"
        class="font-medium text-highlighted"
      >{{ audience.name }}</span>
      <span class="text-muted">{{ t('huvela.audience.summary.version', { number: audience.number }) }}</span>
      <UBadge
        v-if="audience.superseded"
        :label="t('huvela.audience.summary.superseded')"
        color="neutral"
        variant="subtle"
      />
    </div>
    <ul
      v-if="included.length > 0"
      class="flex flex-col gap-1"
    >
      <li
        v-for="(line, index) in included"
        :key="index"
        class="text-default"
      >
        <span
          v-if="index > 0"
          class="text-muted"
        >{{ t('huvela.audience.picker.or') }} </span>{{ line }}
      </li>
    </ul>
    <p
      v-if="audience.persons.length > 0"
      class="text-default"
    >
      {{ t('huvela.audience.summary.listed', { names: namesOf(audience.persons) }) }}
    </p>
    <p
      v-if="excluded.length > 0"
      class="text-default"
    >
      {{ t('huvela.audience.summary.excluded_groups', { groups: excluded.join(` ${t('huvela.audience.picker.or')} `) }) }}
    </p>
    <p
      v-if="audience.exclusions.persons.length > 0"
      class="text-default"
    >
      {{ t('huvela.audience.summary.excluded_persons', { names: namesOf(audience.exclusions.persons) }) }}
    </p>
  </div>
</template>
