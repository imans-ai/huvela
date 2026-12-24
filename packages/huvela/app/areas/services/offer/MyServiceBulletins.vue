<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import ServiceBulletins from './ServiceBulletins.vue';
import type { BulletinView } from './types';

const bulletins = useHuvelaQuery<{ items: readonly BulletinView[] }>('/api/huvela/ui/services/bulletin');
</script>

<template>
  <HuvelaRegion
    v-if="bulletins.data?.items.length"
    :query="bulletins"
  >
    <template #default="{ data }">
      <ServiceBulletins :bulletins="data.items" />
    </template>
  </HuvelaRegion>
</template>
