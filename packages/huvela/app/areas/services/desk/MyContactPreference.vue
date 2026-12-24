<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import ContactPreferenceForm from './ContactPreferenceForm.vue';
import type { ContactPreferenceView } from './worklist-types';

const query = useHuvelaQuery<{ preference: ContactPreferenceView | null }>('/api/huvela/ui/services/contact-preference');
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <ContactPreferenceForm
        :preference="data.preference"
        @saved="query.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
