<script setup lang="ts">
/**
 * The Development tab of the Person Record: the Person's Development Plans as the viewer reads them
 * (the Person, their manager today, HR with a Grant). Props as every Record tab.
 */
import type { PersonRecord } from '../../people';
import PersonPlanPanel from './PersonPlanPanel.vue';

const props = defineProps<{ record: PersonRecord }>();
defineEmits<{ changed: [] }>();
</script>

<template>
  <PersonPlanPanel :person-id="props.record.person.id" />
</template>
