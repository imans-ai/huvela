<script setup lang="ts">
/**
 * The leave-derived Protection Facts of a relationship: the window and, for a reader with the
 * class, the basis; a proposed fact HR confirms or sets aside with a reason. A reader without the
 * class sees "protected" and the window only.
 */
import { ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { useDecideProtection } from './queries';
import type { Protection } from './types';

const props = defineProps<{ protections: readonly Protection[]; canManage: boolean }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves.protection';
const selected = ref<Protection | null>(null);
const note = ref('');
const confirm = useDecideProtection(() => selected.value?.id ?? '', 'confirm');
const dismiss = useDecideProtection(() => selected.value?.id ?? '', 'dismiss');

async function decide(protection: Protection, outcome: 'confirm' | 'dismiss') {
  selected.value = protection;
  const command = outcome === 'confirm' ? confirm : dismiss;
  const done = await command.run({ note: note.value.trim() || null }, { expectedVersion: protection.version });
  if (!done) return;
  note.value = '';
  selected.value = null;
  emit('changed');
}

const windowText = (protection: Protection) => (protection.windowTo
  ? t(`${KEY}.window`, { from: format.date(protection.windowFrom), to: format.date(protection.windowTo) })
  : t(`${KEY}.window_open`, { from: format.date(protection.windowFrom) }));
</script>

<template>
  <ul
    class="flex flex-col gap-3"
    :aria-label="t(`${KEY}.title`)"
  >
    <li
      v-for="protection in props.protections"
      :key="protection.id"
      class="flex flex-col gap-2 rounded-md border border-default p-4"
    >
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium text-highlighted">{{ protection.basis ? t(`${KEY}.bases.${protection.basis}`) : t(`${KEY}.protected`) }}</span>
        <UBadge
          :label="t(`${KEY}.states.${protection.state}`)"
          :color="protection.state === 'confirmed' ? 'success' : protection.state === 'proposed' ? 'warning' : 'neutral'"
          variant="subtle"
        />
      </div>
      <span class="text-sm text-default">{{ windowText(protection) }}</span>
      <span
        v-if="protection.ruleKey && !protection.windowTo"
        class="text-sm text-muted"
      >{{ t(protection.ruleKey) }}</span>
      <span
        v-for="issue in protection.issues"
        :key="issue.code"
        class="text-sm text-warning"
      >{{ t(issue.messageKey, { ...issue.params }) }}</span>
      <div
        v-if="props.canManage && protection.state === 'proposed'"
        class="flex flex-col gap-2"
      >
        <UInput
          v-model="note"
          :placeholder="t(`${KEY}.note_placeholder`)"
          :aria-label="t(`${KEY}.note_placeholder`)"
          class="w-full"
        />
        <div class="flex flex-wrap gap-2">
          <UButton
            :label="t(`${KEY}.confirm`)"
            :loading="confirm.pending && selected?.id === protection.id"
            @click="decide(protection, 'confirm')"
          />
          <UButton
            :label="t(`${KEY}.dismiss`)"
            color="neutral"
            variant="outline"
            :loading="dismiss.pending && selected?.id === protection.id"
            @click="decide(protection, 'dismiss')"
          />
        </div>
        <ImansFormError :message="selected?.id === protection.id ? (confirm.message ?? dismiss.message) : undefined" />
      </div>
    </li>
  </ul>
</template>
