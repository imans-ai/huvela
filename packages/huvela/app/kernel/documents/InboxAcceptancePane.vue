<script setup lang="ts">
/**
 * An Acceptance in the Inbox's reading pane: which document, at what level, since when, and the
 * acceptance itself (`AcceptanceDialog`: the exact text, the statement and the confirmation).
 * Accepting goes through the acceptance's own command; `acted` tells the Inbox to move on and read
 * its list again.
 */
import { computed, ref } from 'vue';
import type { InboxItem } from '../inbox';
import { useTimeFormat } from '../time';
import AcceptanceDialog from './AcceptanceDialog.vue';
import { typeLabel } from './forms';

const props = defineProps<{ item: InboxItem }>();
const emit = defineEmits<{ acted: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const open = ref(false);
const request = computed(() => (props.item.kind === 'acceptance' ? props.item.acceptance : null));
const label = (key: string) => t(key);
</script>

<template>
  <UCard v-if="request">
    <div class="flex flex-col gap-4">
      <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
        <div class="flex flex-col gap-1">
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.document_type') }}
          </dt>
          <dd>{{ typeLabel(request.type, label) }}</dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.level') }}
          </dt>
          <dd>{{ t(`huvela.acceptance.levels.${request.level}`) }}</dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.asked_on') }}
          </dt>
          <dd>{{ format.instant(request.createdAt) }}</dd>
        </div>
      </dl>
      <p class="text-sm text-muted">
        {{ t(`huvela.acceptance.dialog.intro.${request.level}`) }}
      </p>
      <div>
        <UButton
          :label="t('huvela.inbox.actions.acceptance')"
          icon="i-lucide-file-text"
          color="primary"
          class="min-h-12 justify-center"
          @click="open = true"
        />
      </div>
    </div>
    <AcceptanceDialog
      v-model:open="open"
      :request="request"
      @accepted="emit('acted')"
    />
  </UCard>
</template>
