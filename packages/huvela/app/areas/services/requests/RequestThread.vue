<script setup lang="ts">
/**
 * A Service Request's Messages in order: one chronological list, the author and the date on each, a
 * question from the Desk marked as such, a system Message rendered from its copy key. Through the
 * Desk lens it also shows Internal Notes (marked, never mistaken for a Reply), the deliveries of
 * each Reply and the ones still to tell, with a button to record how one was given.
 */
import { localDateTime } from './labels';
import type { DeskMessageView, MessageView } from './types';

const props = defineProps<{
  messages: readonly (MessageView | DeskMessageView)[];
  lens: 'requester' | 'desk';
}>();
const emit = defineEmits<{ deliver: [message: DeskMessageView] }>();

const { t, locale } = useI18n();

function author(message: MessageView): string {
  if (message.authorKind === 'system') return t('huvela.services.requests.mine.system');
  if (props.lens === 'requester') {
    return message.authorKind === 'requester' ? t('huvela.services.requests.mine.you') : (message.authorName ?? t('huvela.services.requests.mine.desk'));
  }
  return message.authorName ?? t('huvela.services.requests.mine.desk');
}

const bodyOf = (message: MessageView) => (message.authorKind === 'system' ? t(message.body) : message.body);
const isDesk = (message: MessageView | DeskMessageView): message is DeskMessageView => 'deliveries' in message;
</script>

<template>
  <ol
    role="list"
    class="flex flex-col gap-3"
  >
    <li
      v-for="message in messages"
      :key="message.id"
      class="flex flex-col gap-2 rounded-md border p-4"
      :class="message.kind === 'internal_note' ? 'border-warning/40 bg-warning/5' : message.authorKind === 'requester' ? 'border-default bg-elevated/50' : 'border-default bg-default'"
    >
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <span class="font-medium text-highlighted">{{ author(message) }}</span>
        <span
          v-if="message.onBehalfByName"
          class="text-muted"
        >
          · {{ message.onBehalfByName }}
        </span>
        <UBadge
          v-if="message.kind === 'internal_note'"
          color="warning"
          variant="subtle"
          icon="i-lucide-lock"
          :label="t('huvela.services.requests.desk.internal_note')"
        />
        <UBadge
          v-if="message.asks"
          color="info"
          variant="subtle"
          icon="i-lucide-circle-help"
          :label="t('huvela.services.requests.mine.asks')"
        />
        <time
          class="ms-auto text-muted"
          :datetime="message.postedAt"
        >
          {{ localDateTime(message.postedAt, locale) }}
        </time>
      </div>
      <p class="text-sm whitespace-pre-line text-default">
        {{ bodyOf(message) }}
      </p>
      <ULink
        v-if="message.relatedRequest"
        :to="message.relatedRequest.href"
        class="text-sm text-primary underline"
      >
        {{ message.relatedRequest.protocol }}
      </ULink>
      <div
        v-if="lens === 'desk' && isDesk(message) && message.kind === 'reply' && message.authorKind !== 'requester'"
        class="flex flex-wrap items-center gap-2 text-sm text-muted"
      >
        <span
          v-for="(delivery, index) in message.deliveries"
          :key="index"
        >
          {{ t(`huvela.services.requests.methods.${delivery.method}`) }} · {{ t(`huvela.services.requests.outcomes.${delivery.outcome}`) }}
        </span>
        <UBadge
          v-if="message.toTell"
          color="warning"
          variant="subtle"
          icon="i-lucide-megaphone"
          :label="t('huvela.services.requests.desk.to_tell')"
        />
        <UButton
          v-if="message.toTell"
          variant="outline"
          color="neutral"
          icon="i-lucide-phone"
          :label="t('huvela.services.requests.desk.record_delivery')"
          @click="emit('deliver', message)"
        />
      </div>
    </li>
  </ol>
</template>
