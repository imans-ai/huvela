<script setup lang="ts">
/**
 * "For me › My record": my Dependants and their Designations. I propose a Dependant or a
 * Designation (HR decides), send a returned proposal again or withdraw one still waiting. Works on
 * a phone: a list with large actions.
 */
import DependantsPanel from './DependantsPanel.vue';
import { useMyDependants } from './queries';

const dependants = useMyDependants();
</script>

<template>
  <DependantsPanel
    mode="self"
    :query="dependants"
    :can-act="true"
  />
</template>
