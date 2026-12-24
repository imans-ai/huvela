<script setup lang="ts">
/**
 * Picks the Document that evidences a Deduction Authorisation (the court order, the signed
 * authorisation, the plan's adhesion, the government's instruction) among the person's Documents
 * the viewer may see. A Document not stored yet is uploaded from the Person Record first.
 */
import { computed } from 'vue';
import { documentName, useDocumentsOf } from '../../../kernel/documents';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{ personId: string }>();
const documentId = defineModel<string | undefined>();

const { t } = useI18n();
const format = useTimeFormat();
const documents = useDocumentsOf(() => ({ personId: props.personId }));
const items = computed(() => (documents.data ?? []).map(item => ({
  value: item.id,
  label: documentName(item, key => t(key)),
  description: format.instant(item.createdAt, { dateStyle: 'medium' }),
})));
</script>

<template>
  <USelectMenu
    v-model="documentId"
    class="w-full"
    value-key="value"
    :items="items"
    :loading="documents.status === 'loading'"
    :placeholder="items.length === 0 ? t('huvela.pay.authorisations.form.no_documents') : t('huvela.pay.authorisations.form.pick_document')"
  />
</template>
