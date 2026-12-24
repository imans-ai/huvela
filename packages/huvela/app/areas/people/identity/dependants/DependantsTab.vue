<script setup lang="ts">
/**
 * The Dependants tab of the Person Record: the Person's Dependants with their Designations. Listed
 * by the record only for a viewer who reads `personal_identity` about the Person; a holder of
 * `huvela.people.manage` acts on them (not on their own record, which they change through "My
 * record" like anyone else).
 *
 * Props and events as every Record tab (`OverviewTab.vue`).
 */
import { computed } from 'vue';
import type { PersonRecord } from '../persons';
import DependantsPanel from './DependantsPanel.vue';
import { useDependants } from './queries';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const session = useImansSession();
const dependants = useDependants(() => props.record.person.id);
const canAct = computed(() => session.can('huvela.people.manage') && !props.record.self);
</script>

<template>
  <DependantsPanel
    mode="hr"
    :query="dependants"
    :can-act="canAct"
    @changed="emit('changed')"
  />
</template>
