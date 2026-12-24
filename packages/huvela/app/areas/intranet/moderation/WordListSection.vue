<script setup lang="ts">
/**
 * The word list of the intranet settings: words or short phrases, one per line, that hold a post or
 * a comment for a moderator before it appears. Matched without case or accents, as whole words;
 * nothing is refused or rewritten, and nothing here uses AI.
 */
import { ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
const toast = useToast();
const list = useHuvelaQuery<{ terms: string[] }>('/api/huvela/ui/intranet/settings/word-list');
const save = useHuvelaCommand<{ terms: string[] }, { terms: string[] }>('POST', '/api/huvela/ui/intranet/settings/word-list');
const text = ref('');

watch(() => list.data, (data) => {
  if (data) text.value = data.terms.join('\n');
}, { immediate: true });

async function onSave() {
  const done = await save.run({ terms: text.value.split('\n').map(line => line.trim()).filter(line => line !== '') });
  toast.add(done ? { title: t('huvela.intranet.moderation.word_list.saved'), color: 'success' } : { title: save.message ?? '', color: 'error' });
  await list.refresh();
}
</script>

<template>
  <ImansFormSection
    :title="t('huvela.intranet.moderation.word_list.title')"
    :description="t('huvela.intranet.moderation.word_list.help')"
  >
    <HuvelaRegion :query="list">
      <template #default>
        <div class="flex flex-col gap-3">
          <UTextarea
            v-model="text"
            class="w-full"
            :rows="6"
            :aria-label="t('huvela.intranet.moderation.word_list.title')"
          />
          <UButton
            class="self-start"
            icon="i-lucide-save"
            :label="t('huvela.intranet.moderation.word_list.save')"
            :loading="save.pending"
            @click="onSave"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansFormSection>
</template>
