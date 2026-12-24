<script setup lang="ts">
/** One evidence Document of a change request, in the documents module's viewer (access-checked and logged there). */
import { DocumentViewer, useDocument } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

const props = defineProps<{ documentId: string }>();
const document = useDocument(() => props.documentId);
</script>

<template>
  <HuvelaRegion :query="document">
    <template #default="{ data }">
      <DocumentViewer :document="data" />
    </template>
  </HuvelaRegion>
</template>
