<script setup lang="ts">
/**
 * The completeness flag of one report on "My team": how many findings block or warn, never which
 * documents. Reads the team's flags once (the query is shared by every row). Nothing is shown for a
 * report with no finding. Props: `relationshipId`, as the badge slot of "My team" passes it.
 */
import { computed } from 'vue';
import { useTeamCompleteness } from './queries';

const props = defineProps<{ relationshipId: string }>();

const { t } = useI18n();
const KEY = 'huvela.people.requirements_completeness.team';
const flags = useTeamCompleteness();
const flag = computed(() => flags.data?.find(item => item.relationshipId === props.relationshipId) ?? null);
</script>

<template>
  <UBadge
    v-if="flag && flag.blocking > 0"
    :label="t(`${KEY}.blocking`, { count: flag.blocking }, flag.blocking)"
    color="error"
    variant="subtle"
  />
  <UBadge
    v-else-if="flag && flag.warnings > 0"
    :label="t(`${KEY}.warnings`, { count: flag.warnings }, flag.warnings)"
    color="warning"
    variant="subtle"
  />
</template>
