<script setup lang="ts">
/**
 * Writing a post: the text, the Space (the Mural unless the reader may post elsewhere too), the
 * people it names, and Post. The first post asks for the Community Guidelines and then goes out; a
 * Publishing Restriction is said plainly with its end; a text the word list holds is told to its
 * author as waiting for a moderator. Images and PDF files are added under the text; the notice
 * about colleagues' images and personal data sits under the box. One column on every width.
 */
import { computed, ref } from 'vue';
import { watchScreenData } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import AttachmentPicker from '../publications/AttachmentPicker.vue';
import SensitiveTextPrompt from '../publications/SensitiveTextPrompt.vue';
import { type PickedAttachment, attachmentInputs } from '../publications/attachments';
import type { PersonLabel } from '../publications/types';
import GuidelinesSlideover from './GuidelinesSlideover.vue';
import MentionPicker from './MentionPicker.vue';
import { useComposer, useInteractionCommands } from './queries';
import { guidelinesFailure } from './types';

const emit = defineEmits<{ posted: [id: string] }>();
const { t, locale } = useI18n();
const format = useTimeFormat();
const composer = useComposer();
const commands = useInteractionCommands();
const body = ref('');
const spaceId = ref<string>('');
const mentions = ref<PersonLabel[]>([]);
const files = ref<PickedAttachment[]>([]);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const asking = ref(false);

const spaceItems = computed(() => (composer.data?.spaces ?? []).map(space => ({
  value: space.id,
  label: space.mural ? t('huvela.intranet.interactions.composer.mural') : space.name,
})));
const visible = computed(() => composer.data !== undefined && composer.data.canPost && (composer.data.spaces.length > 0 || composer.data.muralPending));
const empty = computed(() => body.value.replace(/<[^>]*>/g, '').trim() === '');

watchScreenData(() => composer.data, (view) => {
  if (view && !spaceId.value) spaceId.value = view.spaces[0]?.id ?? '';
});

async function send() {
  error.value = null;
  notice.value = null;
  const saved = await commands.post.run({
    spaceId: spaceId.value || null,
    bodyHtml: body.value,
    locale: locale.value,
    mentions: mentions.value.map(person => person.personId),
    attachments: attachmentInputs(files.value),
  });
  if (!saved) {
    if (guidelinesFailure(commands.post.failure)) {
      asking.value = true;
      return;
    }
    error.value = commands.post.message ?? null;
    return;
  }
  body.value = '';
  mentions.value = [];
  files.value = [];
  if (saved.held) notice.value = t('huvela.intranet.interactions.composer.held');
  await composer.refresh();
  emit('posted', saved.id);
}
</script>

<template>
  <section
    v-if="visible"
    class="flex flex-col gap-3 rounded-md border border-default p-4"
    :aria-label="t('huvela.intranet.interactions.composer.title')"
  >
    <ImansSectionHeader :title="t('huvela.intranet.interactions.composer.title')" />
    <UAlert
      v-if="composer.data?.restriction"
      color="warning"
      variant="subtle"
      icon="i-lucide-ban"
      :title="t('huvela.intranet.interactions.composer.restricted', { date: format.instant(composer.data.restriction.endsAt, { dateStyle: 'long', timeStyle: 'short' }) })"
      :description="t(`huvela.intranet.moderation.restriction_reasons.${composer.data.restriction.reason}`)"
    />
    <template v-else>
      <USelect
        v-if="spaceItems.length > 1"
        v-model="spaceId"
        :items="spaceItems"
        :aria-label="t('huvela.intranet.interactions.composer.space')"
      />
      <ImansRichText
        v-model="body"
        :max-length="5000"
        :placeholder="t('huvela.intranet.interactions.composer.placeholder')"
      />
      <MentionPicker
        v-model="mentions"
        :space-id="spaceId || null"
      />
      <SensitiveTextPrompt :texts="[body]" />
      <AttachmentPicker
        v-model="files"
        images-notice
      />
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.interactions.composer.images_notice') }}
      </p>
      <ImansFormError
        v-if="error"
        :message="error"
      />
      <UAlert
        v-if="notice"
        color="info"
        variant="subtle"
        icon="i-lucide-hourglass"
        :title="notice"
      />
      <UButton
        class="self-start"
        icon="i-lucide-send"
        :label="t('huvela.intranet.interactions.composer.submit')"
        :loading="commands.post.pending"
        :disabled="empty"
        @click="send"
      />
    </template>
    <GuidelinesSlideover
      v-model:open="asking"
      @confirmed="send"
    />
  </section>
</template>
