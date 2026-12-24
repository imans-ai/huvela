<script setup lang="ts">
/**
 * One Feedback as its reader sees it: who wrote to whom and when, the framework's parts with their
 * names, the Competency it cites, and who it is visible to, in words. A recipient sees that a new
 * item arrived and opens it to read it (opening ends the author's edit window); a redacted item is
 * a stub. The author edits while it is unopened and may withdraw it; the recipient archives it; the
 * recipient and a manager who reads it may report it.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { partsOf, textIn } from './model';
import { useFeedbackCommands } from './queries';
import ReportFeedbackSlideover from './ReportFeedbackSlideover.vue';
import type { FeedbackItem } from './types';

const props = defineProps<{ item: FeedbackItem }>();
const emit = defineEmits<{ changed: []; edit: [item: FeedbackItem] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const commands = useFeedbackCommands(() => props.item.id);
const reporting = ref(false);

const unknown = computed(() => t('huvela.performance.feedback.card.someone'));
const author = computed(() => props.item.author.name ?? unknown.value);
const recipient = computed(() => props.item.recipient.name ?? unknown.value);
const parts = computed(() => partsOf(props.item.framework, props.item.body));
const sealed = computed(() => props.item.reader === 'recipient' && !props.item.opened && props.item.state === 'sent');
const heading = computed(() => {
  if (props.item.reader === 'author') return t('huvela.performance.feedback.card.to', { name: recipient.value });
  if (props.item.reader === 'manager') return t('huvela.performance.feedback.card.between', { author: author.value, recipient: recipient.value });
  return t('huvela.performance.feedback.card.from', { name: author.value });
});

function done(message: string | undefined, success: string): void {
  if (message !== undefined) {
    toast.add({ title: message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: success, color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}

async function open() {
  const opened = await commands.open.run({});
  if (!opened) done(commands.open.message ?? t('huvela.performance.feedback.card.failed'), '');
  else emit('changed');
}

async function archive(archived: boolean) {
  const saved = await commands.archive.run({ archived });
  done(saved ? undefined : commands.archive.message ?? t('huvela.performance.feedback.card.failed'), archived ? t('huvela.performance.feedback.card.archived') : t('huvela.performance.feedback.card.unarchived'));
}

async function withdraw() {
  const confirmed = await confirm({
    title: t('huvela.performance.feedback.card.withdraw_title'),
    description: t('huvela.performance.feedback.card.withdraw_description', { name: recipient.value }),
    confirmLabel: t('huvela.performance.feedback.card.withdraw'),
    destructive: true,
  });
  if (!confirmed) return;
  const removed = await commands.withdraw.run({}, { expectedVersion: props.item.version });
  done(removed ? undefined : commands.withdraw.message ?? t('huvela.performance.feedback.card.failed'), t('huvela.performance.feedback.card.withdrawn'));
}

const menu = computed(() => {
  const items: { label: string; icon: string; onSelect: () => void }[] = [];
  const item = props.item;
  if (item.reader === 'author' && item.editable) items.push({ label: t('huvela.performance.feedback.card.edit'), icon: 'i-lucide-pencil', onSelect: () => emit('edit', item) });
  if (item.reader === 'author') items.push({ label: t('huvela.performance.feedback.card.withdraw'), icon: 'i-lucide-undo-2', onSelect: () => void withdraw() });
  if (item.reader === 'recipient' && !sealed.value) {
    items.push(item.archived
      ? { label: t('huvela.performance.feedback.card.unarchive'), icon: 'i-lucide-archive-restore', onSelect: () => void archive(false) }
      : { label: t('huvela.performance.feedback.card.archive'), icon: 'i-lucide-archive', onSelect: () => void archive(true) });
  }
  const startReport = () => {
    reporting.value = true;
  };
  if (item.reader !== 'author' && item.state === 'sent' && !item.reportedByViewer && !sealed.value) {
    items.push({ label: t('huvela.performance.feedback.card.report'), icon: 'i-lucide-flag', onSelect: startReport });
  }
  return [items];
});
</script>

<template>
  <article
    class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
    :aria-label="heading"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="flex min-w-0 flex-col gap-1">
        <h3 class="font-heading text-base font-medium text-highlighted">
          {{ heading }}
        </h3>
        <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
          <time :datetime="item.sentAt">{{ format.instant(item.sentAt, { dateStyle: 'medium' }) }}</time>
          <span v-if="item.editedAt">· {{ t('huvela.performance.feedback.card.edited') }}</span>
          <UBadge
            v-if="sealed"
            :label="t('huvela.performance.feedback.card.new')"
            icon="i-lucide-mail"
            color="primary"
            variant="subtle"
          />
          <UBadge
            v-if="item.competency"
            :label="textIn(item.competency.name, locale)"
            icon="i-lucide-gem"
            color="neutral"
            variant="outline"
          />
          <UBadge
            :label="t(`huvela.performance.feedback.visibility_short.${item.visibility}`)"
            :icon="item.visibility === 'recipient' ? 'i-lucide-lock' : 'i-lucide-users'"
            color="neutral"
            variant="outline"
          />
          <UBadge
            v-if="item.answersRequest"
            :label="t('huvela.performance.feedback.card.answer')"
            icon="i-lucide-message-circle-question"
            color="neutral"
            variant="outline"
          />
          <UBadge
            v-if="item.reportedByViewer"
            :label="t('huvela.performance.feedback.card.reported')"
            icon="i-lucide-flag"
            color="warning"
            variant="outline"
          />
        </div>
      </div>
      <UDropdownMenu
        v-if="menu[0]!.length > 0"
        :items="menu"
        :content="{ align: 'end' }"
      >
        <ImansIconButton
          icon="i-lucide-ellipsis-vertical"
          :label="t('huvela.performance.feedback.card.menu', { name: heading })"
          variant="ghost"
        />
      </UDropdownMenu>
    </div>
    <div
      v-if="sealed"
      class="flex flex-wrap items-center gap-3"
    >
      <p class="text-sm text-default">
        {{ t('huvela.performance.feedback.card.sealed') }}
      </p>
      <UButton
        icon="i-lucide-mail-open"
        :label="t('huvela.performance.feedback.card.open')"
        :loading="commands.open.pending"
        @click="open"
      />
    </div>
    <p
      v-else-if="item.state === 'redacted'"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.feedback.card.redacted') }}
    </p>
    <dl
      v-else
      class="flex flex-col gap-2"
    >
      <div
        v-for="entry in parts"
        :key="entry.part"
        class="flex flex-col gap-1"
      >
        <dt
          v-if="item.framework !== 'none'"
          class="text-sm font-medium text-highlighted"
        >
          {{ t(`huvela.performance.feedback.parts.${entry.part}`) }}
        </dt>
        <dd class="whitespace-pre-line">
          {{ entry.text }}
        </dd>
      </div>
    </dl>
    <ReportFeedbackSlideover
      v-model:open="reporting"
      :feedback-id="item.id"
      @reported="emit('changed')"
    />
  </article>
</template>
