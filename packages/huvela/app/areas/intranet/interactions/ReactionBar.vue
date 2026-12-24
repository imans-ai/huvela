<script setup lang="ts">
/**
 * The four reactions of a post, an announcement or a comment: each a button with its word and its
 * count, pressed when it is the reader's own; pressing it again takes it back. Counts only:
 * nobody's reactions are listed. The first reaction asks for the Community Guidelines.
 */
import { ref } from 'vue';
import GuidelinesSlideover from './GuidelinesSlideover.vue';
import { useInteractionCommands } from './queries';
import { REACTIONS, type Reaction, type ReactionSummary, type TargetRef, guidelinesFailure } from './types';

const props = defineProps<{ target: TargetRef; summary: ReactionSummary }>();
const emit = defineEmits<{ changed: [summary: ReactionSummary] }>();
const { t } = useI18n();
const commands = useInteractionCommands();
const current = ref<ReactionSummary>(props.summary);
const asking = ref(false);
const waiting = ref<Reaction | null>(null);
const error = ref<string | null>(null);

const ICONS: Readonly<Record<Reaction, string>> = {
  like: 'i-lucide-thumbs-up',
  celebrate: 'i-lucide-party-popper',
  support: 'i-lucide-hand-heart',
  thanks: 'i-lucide-heart-handshake',
};

async function press(code: Reaction) {
  error.value = null;
  const next = current.value.mine === code ? null : code;
  const done = await commands.react.run({ target: props.target, code: next });
  if (!done) {
    if (guidelinesFailure(commands.react.failure)) {
      waiting.value = code;
      asking.value = true;
      return;
    }
    error.value = commands.react.message ?? null;
    return;
  }
  current.value = done;
  emit('changed', done);
}

async function afterGuidelines() {
  const code = waiting.value;
  waiting.value = null;
  if (code) await press(code);
}
</script>

<template>
  <div class="flex flex-col gap-1">
    <div
      class="flex flex-wrap gap-2"
      role="group"
      :aria-label="t('huvela.intranet.interactions.reactions.label')"
    >
      <UButton
        v-for="code in REACTIONS"
        :key="code"
        :icon="ICONS[code]"
        :color="current.mine === code ? 'primary' : 'neutral'"
        :variant="current.mine === code ? 'soft' : 'outline'"
        :aria-pressed="current.mine === code"
        :disabled="commands.react.pending"
        :label="t('huvela.intranet.interactions.reactions.button', { reaction: t(`huvela.intranet.interactions.reactions.codes.${code}`), count: current.counts[code] })"
        @click="press(code)"
      />
    </div>
    <ImansFormError
      v-if="error"
      :message="error"
    />
    <GuidelinesSlideover
      v-model:open="asking"
      @confirmed="afterGuidelines"
    />
  </div>
</template>
