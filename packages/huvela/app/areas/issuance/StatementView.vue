<script setup lang="ts">
import type { Statement } from './model';

defineProps<{ item: Statement }>();
</script>

<template>
  <div class="flex flex-col gap-3">
    <p class="font-medium">
      {{ item.statement }}
    </p>
    <iframe
      v-if="item.content.kind === 'html'"
      :srcdoc="item.content.html"
      :title="item.request.title ?? item.statement"
      sandbox=""
      class="min-h-64 w-full rounded-lg border border-default bg-default"
    />
    <UButton
      v-else
      :to="item.content.link.url"
      target="_blank"
      external
      variant="outline"
      icon="i-lucide-file-text"
      class="self-start"
    >
      {{ item.content.fileName }}
    </UButton>
  </div>
</template>
