<script setup lang="ts">
import { PersonAvatar } from '../../kernel/people-port';
/**
 * One Recognition: who thanked whom, for which Company Value, the message and the day. No
 * reactions, comments, counts or points. The author and the recipients also see where it stands (on
 * the wall, waiting for an answer, between them) and act on it: a recipient on "ask me first"
 * answers the question, a recipient hides it, the author withdraws it; anyone else may report it.
 * The intranet's feed shows the same card with `actions` off.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../kernel/time';
import { cardActions, namesOf, personName, valueName } from './labels';
import { useRecognitionCommands } from './queries';
import ReportSlideover from './ReportSlideover.vue';
import type { RecognitionCard } from './types';

const props = withDefaults(defineProps<{ card: RecognitionCard; actions?: boolean }>(), { actions: true });
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const commands = useRecognitionCommands(() => props.card.id);
const reporting = ref(false);

const author = computed(() => personName(props.card.author, t));
const recipients = computed(() => namesOf(props.card.recipients, t, locale.value));
const allowed = computed(() => (props.actions ? cardActions(props.card) : { answer: false, hide: false, withdraw: false, report: false }));
const status = computed(() => {
  if (props.card.role === 'colleague') return null;
  if (props.card.publication === 'public') return { label: t('huvela.recognition.card.status.public'), icon: 'i-lucide-globe', color: 'success' as const };
  if (props.card.publication === 'waiting') return { label: t('huvela.recognition.card.status.waiting'), icon: 'i-lucide-hourglass', color: 'warning' as const };
  return { label: t('huvela.recognition.card.status.private'), icon: 'i-lucide-lock', color: 'neutral' as const };
});

function done(message: string | undefined, success: string): void {
  if (message !== undefined) {
    toast.add({ title: message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: success, color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}

async function answer(allow: boolean) {
  const saved = await commands.answer.run({ allow }, { expectedVersion: props.card.version });
  done(saved ? undefined : commands.answer.message ?? t('huvela.recognition.card.failed'), allow ? t('huvela.recognition.card.answered_public') : t('huvela.recognition.card.answered_private'));
}

async function hide() {
  const confirmed = await confirm({
    title: t('huvela.recognition.card.hide_title'),
    description: t('huvela.recognition.card.hide_description', { author: author.value }),
    confirmLabel: t('huvela.recognition.card.hide'),
    destructive: true,
  });
  if (!confirmed) return;
  const removed = await commands.hide.run({}, { expectedVersion: props.card.version });
  done(removed ? undefined : commands.hide.message ?? t('huvela.recognition.card.failed'), t('huvela.recognition.card.hidden'));
}

async function withdraw() {
  const confirmed = await confirm({
    title: t('huvela.recognition.card.withdraw_title'),
    description: t('huvela.recognition.card.withdraw_description', { recipients: recipients.value }),
    confirmLabel: t('huvela.recognition.card.withdraw'),
    destructive: true,
  });
  if (!confirmed) return;
  const removed = await commands.withdraw.run({}, { expectedVersion: props.card.version });
  done(removed ? undefined : commands.withdraw.message ?? t('huvela.recognition.card.failed'), t('huvela.recognition.card.withdrawn'));
}

const menu = computed(() => {
  const items: { label: string; icon: string; onSelect: () => void }[] = [];
  if (allowed.value.hide) items.push({ label: t('huvela.recognition.card.hide'), icon: 'i-lucide-eye-off', onSelect: () => void hide() });
  if (allowed.value.withdraw) items.push({ label: t('huvela.recognition.card.withdraw'), icon: 'i-lucide-undo-2', onSelect: () => void withdraw() });
  const startReport = () => {
    reporting.value = true;
  };
  if (allowed.value.report) items.push({ label: t('huvela.recognition.card.report'), icon: 'i-lucide-flag', onSelect: startReport });
  return [items];
});
</script>

<template>
  <article
    class="flex flex-col gap-3 py-4"
    :aria-label="t('huvela.recognition.card.label', { author, recipients })"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 items-start gap-3">
        <PersonAvatar
          :person-id="card.author.restricted ? null : card.author.personId"
          :name="card.author.restricted ? '' : author"
          aria-hidden="true"
        />
        <div class="flex min-w-0 flex-col gap-1">
          <p class="text-sm text-highlighted">
            {{ t('huvela.recognition.card.thanked', { author, recipients }) }}
          </p>
          <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
            <time :datetime="card.givenAt">{{ format.instant(card.givenAt, { dateStyle: 'medium' }) }}</time>
            <UBadge
              v-if="card.value"
              :label="valueName(card.value, locale, t)"
              icon="i-lucide-gem"
              color="primary"
              variant="subtle"
            />
            <UBadge
              v-if="status"
              :label="status.label"
              :icon="status.icon"
              :color="status.color"
              variant="outline"
            />
          </div>
        </div>
      </div>
      <UDropdownMenu
        v-if="menu[0]!.length > 0"
        :items="menu"
        :content="{ align: 'end' }"
      >
        <ImansIconButton
          icon="i-lucide-ellipsis-vertical"
          :label="t('huvela.recognition.card.menu', { author })"
          variant="ghost"
        />
      </UDropdownMenu>
    </div>
    <p
      v-if="card.message"
      class="whitespace-pre-line"
    >
      {{ card.message }}
    </p>
    <p
      v-else
      class="text-sm text-muted"
    >
      {{ t('huvela.recognition.card.message_removed') }}
    </p>
    <div
      v-if="allowed.answer"
      class="flex flex-col gap-2 rounded-md border border-default p-3"
    >
      <p class="text-sm">
        {{ t('huvela.recognition.card.question') }}
      </p>
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-globe"
          :label="t('huvela.recognition.card.allow')"
          :loading="commands.answer.pending"
          @click="answer(true)"
        />
        <UButton
          icon="i-lucide-lock"
          color="neutral"
          variant="outline"
          :label="t('huvela.recognition.card.keep_private')"
          :loading="commands.answer.pending"
          @click="answer(false)"
        />
      </div>
    </div>
    <ReportSlideover
      v-if="allowed.report"
      v-model:open="reporting"
      :recognition-id="card.id"
      @reported="emit('changed')"
    />
  </article>
</template>
