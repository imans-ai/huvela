<script setup lang="ts">
/**
 * The reading pane of an item whose owner registered no pane: what it is, who it is about, when it
 * is due and since when it waits, with its one action. An Inbox Acknowledgement is marked as seen
 * right here; an area's work opens where its owner deals with it.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../time';
import { type InboxItem, dueText, itemContext, itemTitle } from './forms';
import { useMarkSeen } from './queries';

const props = defineProps<{ item: InboxItem }>();
const emit = defineEmits<{ acted: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
const seen = useMarkSeen();
const seeing = ref(false);
const name = computed(() => itemTitle(props.item, translate));

async function markSeen() {
  seeing.value = true;
  const done = await seen.run({ id: props.item.id });
  seeing.value = false;
  if (done) emit('acted');
}
</script>

<template>
  <UCard>
    <div class="flex flex-col gap-4">
      <dl class="grid grid-cols-1 gap-3 text-sm @md:grid-cols-2">
        <div class="flex flex-col gap-1">
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.what') }}
          </dt>
          <dd>{{ itemContext(item, translate) }}</dd>
        </div>
        <div class="flex flex-col gap-1">
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.due') }}
          </dt>
          <dd>{{ dueText(item, translate, date => format.date(date)) }}</dd>
        </div>
        <div
          v-if="item.since"
          class="flex flex-col gap-1"
        >
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.since') }}
          </dt>
          <dd>{{ format.instant(item.since) }}</dd>
        </div>
        <div
          v-if="item.onBehalfOf"
          class="flex flex-col gap-1"
        >
          <dt class="text-muted">
            {{ t('huvela.inbox.pane.for') }}
          </dt>
          <dd>{{ t('huvela.inbox.on_behalf_of', { name: item.onBehalfOf }) }}</dd>
        </div>
      </dl>
      <ImansFormError :message="seen.message ?? null" />
      <div class="flex flex-col gap-3 @md:flex-row">
        <UButton
          v-if="item.kind === 'acknowledgement'"
          :label="t('huvela.inbox.actions.acknowledgement')"
          :aria-label="t('huvela.inbox.actions.named', { action: t('huvela.inbox.actions.acknowledgement'), name })"
          :loading="seeing"
          icon="i-lucide-check"
          color="primary"
          class="min-h-12 justify-center"
          @click="markSeen()"
        />
        <UButton
          v-if="item.link"
          :label="item.kind === 'acknowledgement' ? t('huvela.inbox.actions.open') : t(`huvela.inbox.actions.${item.kind}`)"
          :to="item.link"
          :color="item.kind === 'acknowledgement' ? 'neutral' : 'primary'"
          :variant="item.kind === 'acknowledgement' ? 'outline' : 'solid'"
          trailing-icon="i-lucide-chevron-right"
          class="min-h-12 justify-center"
        />
      </div>
    </div>
  </UCard>
</template>
