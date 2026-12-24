<script setup lang="ts">
import type { PersonRecord } from '../../people';
import { useAccess } from '../../../kernel/access';
import TalentPanel from './TalentPanel.vue';

defineProps<{ record: PersonRecord }>();
const access = useAccess();
</script>

<template>
  <TalentPanel
    v-if="access.mayUse('huvela.talent.read') && access.mayOpen('huvela.performance.view')"
    :person-id="record.person.id"
  />
</template>
