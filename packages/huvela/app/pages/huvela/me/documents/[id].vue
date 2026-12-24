<script setup lang="ts">
/**
 * For me › My documents › one Document. When the Document waits for the viewer's Acceptance (or
 * they accepted it), the page is the reading mode: the text at full width, a sticky bar whose
 * button names the level, and the receipt under the text once accepted. Otherwise it shows the
 * Document's versions, each downloaded through a short-lived read link. Another person's Document
 * is not found.
 */
import { computed } from 'vue';
import { AcceptanceReader, DocumentViewer, requestForDocument, useDocument, useMyAcceptances } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.documents.nav.mine', to: '/huvela/me/documents' },
    { labelKey: 'huvela.documents.viewer.crumb' },
  ],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const documentId = computed(() => String(route.params.id));
const mine = useMyAcceptances();
const asked = computed(() => (mine.data ? requestForDocument(mine.data, documentId.value) : null));
const record = useDocument(documentId);
</script>

<template>
  <ImansPage
    id="huvela-me-document"
    :width="asked ? 'wide' : 'narrow'"
  >
    <AcceptanceReader
      v-if="asked"
      :key="asked.id"
      :request="asked"
      @accepted="mine.refresh()"
    />
    <HuvelaRegion
      v-else-if="mine.status === 'loading'"
      :query="mine"
    >
      <template #default>
        <span />
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-else
      :query="record"
      :not-found="{ icon: 'i-lucide-file-x', title: t('huvela.documents.viewer.not_found.title'), description: t('huvela.documents.viewer.not_found.description'), actionLabel: t('huvela.documents.viewer.back'), actionTo: '/huvela/me/documents' }"
    >
      <template #default="{ data }">
        <DocumentViewer :document="data" />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
