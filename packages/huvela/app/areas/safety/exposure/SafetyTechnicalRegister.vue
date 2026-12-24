<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ documentId?: string }>();
const { t } = useI18n();
const records = useHuvelaQuery<{ documents: { id: string; title: string; effectiveFrom: string; reviewBy: string | null; signer: { name: string } }[]; professionals: { id: string; name: string; council: string; jurisdiction: string; number: string }[] }>('/api/huvela/ui/safety/technical', {
  query: () => ({ documentId: props.documentId }),
  isEmpty: data => !data.documents.length && (!!props.documentId || !data.professionals.length),
});
</script>

<template>
  <HuvelaRegion
    :query="records"
    :empty="{ icon: 'i-lucide-file-text', title: t('huvela.safety.register.empty_title'), description: t('huvela.safety.register.empty_description') }"
  >
    <template #default="{ data }">
      <ul
        role="list"
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="row in data.documents"
          :key="row.id"
          class="flex flex-col gap-1 py-3"
        >
          <NuxtLink
            v-if="!documentId"
            :to="`/huvela/safety/documents/${row.id}`"
            class="font-medium hover:underline"
          >{{ row.title }}</NuxtLink>
          <strong v-else>{{ row.title }}</strong>
          <span>{{ row.signer.name }} · {{ row.effectiveFrom }}</span>
        </li>
      </ul>
      <ul
        v-if="!documentId"
        role="list"
        class="flex flex-col divide-y divide-default"
      >
        <li
          v-for="row in data.professionals"
          :key="row.id"
          class="flex flex-col gap-1 py-3"
        >
          <strong>{{ row.name }}</strong>
          <span>{{ row.council }} · {{ row.jurisdiction }} · {{ row.number }}</span>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
