<script setup lang="ts">
/**
 * The Inbox's reading pane of a Read Confirmation Request (source `intranet.read_confirmations`):
 * the announcement's title and due date, the notice its request carries, and the way to the full
 * view, where reading and confirming happen. Seeing it here is not an open.
 */
import { computed } from 'vue';
import type { InboxItem } from '../../../kernel/inbox';
import { useTimeFormat } from '../../../kernel/time';
import ConfirmationNotice from './ConfirmationNotice.vue';

const props = defineProps<{ item: InboxItem }>();

const { t } = useI18n();
const format = useTimeFormat();
const detail = computed<Readonly<Record<string, unknown>>>(() => ('detail' in props.item && props.item.detail ? props.item.detail : {}));
const shared = computed(() => detail.value.notice === 'opened_and_confirmed');
const policyLinked = computed(() => detail.value.policyLinked === true);
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-4">
      <p class="font-medium text-highlighted">
        {{ item.title }}
      </p>
      <p
        v-if="item.dueOn"
        class="text-sm"
      >
        {{ t('huvela.intranet.announcements.home.due', { date: format.date(item.dueOn) }) }}
      </p>
      <ConfirmationNotice
        :shared="shared"
        :policy-linked="policyLinked"
      />
      <UButton
        v-if="item.link"
        class="min-h-12 justify-center self-start"
        icon="i-lucide-book-open-check"
        :label="t('huvela.intranet.announcements.inbox.open')"
        :to="item.link"
      />
    </div>
  </UCard>
</template>
