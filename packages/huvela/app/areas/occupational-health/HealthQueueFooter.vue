<script setup lang="ts">
import type { HealthQueue } from './queue';

const { queue } = defineProps<{ queue: HealthQueue }>();
const { list, query } = queue;
</script>

<template>
  <ImansListFooter
    v-if="query.data?.total"
    v-model:page="list.page.value"
    v-model:page-size="list.pageSize.value"
    :total="query.data.total"
    :page-sizes="list.pageSizes"
  />
</template>
