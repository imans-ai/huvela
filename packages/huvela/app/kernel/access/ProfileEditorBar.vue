<script setup lang="ts">
/**
 * The footer of the profile editor: the dirty count, Cancel and Save, bound to the editor's form so
 * Save submits it (Enter does too). Creating is always actionable; editing saves only a change, as
 * the next version. Nothing to commit for a retired profile or a viewer who cannot manage access.
 */
import type { ProfileEditorState } from './editor';

defineProps<{ editor: ProfileEditorState }>();

const { t } = useI18n();
</script>

<template>
  <ImansStickyBar
    v-if="editor.query.status === 'ready' && !editor.readOnly.value"
    :form-id="editor.form.id"
    :saving="editor.saving.value"
    :dirty-count="editor.mode === 'edit' ? editor.form.dirtyCount.value : undefined"
    :submit-label="editor.mode === 'create' ? t('huvela.access.editor.create') : t('huvela.access.editor.save')"
    :cancel-label="editor.mode === 'edit' && editor.form.isDirty.value ? t('huvela.access.editor.discard') : undefined"
    @cancel="editor.cancel()"
  />
</template>
