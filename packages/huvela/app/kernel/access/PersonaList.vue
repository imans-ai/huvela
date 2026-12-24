<script setup lang="ts">
/**
 * The demo personas as large buttons, one per row on a phone and two per row on a wide container,
 * with the one in use marked and a way back to oneself. Used by the Home card and the persona panel
 * of the users page; both give it the personas and refresh what they show on `changed`.
 */
import { computed } from 'vue';
import { useHuvelaCommand } from '../screens';

export interface PersonaItem {
  readonly key: string;
  readonly name: string;
  readonly current: boolean;
}

const props = defineProps<{ personas: readonly PersonaItem[] }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const toast = useToast();
const switching = useHuvelaCommand<{ key: string }, unknown>('POST', '/api/huvela/ui/access/personas/switch');
const leaving = useHuvelaCommand<Record<string, never>, unknown>('POST', '/api/huvela/ui/access/personas/leave');
const actingAs = computed(() => props.personas.some(persona => persona.current));

async function act(persona: PersonaItem) {
  const done = await switching.run({ key: persona.key });
  if (done === undefined) {
    toast.add({ title: switching.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.access.personas.done', { name: persona.name }), color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}

async function leave() {
  await leaving.run({});
  // Leave returns 204: an empty result is also a successful command.
  if (leaving.failure) {
    toast.add({ title: leaving.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.access.personas.left'), color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul
      class="grid grid-cols-1 gap-2 @xl:grid-cols-2"
      :aria-label="t('huvela.access.personas.title')"
    >
      <li
        v-for="persona in personas"
        :key="persona.key"
      >
        <UButton
          :label="t(`huvela.access.personas.keys.${persona.key}`, { name: persona.name })"
          :icon="persona.current ? 'i-lucide-user-check' : 'i-lucide-user-round'"
          :color="persona.current ? 'primary' : 'neutral'"
          :variant="persona.current ? 'soft' : 'outline'"
          :aria-pressed="persona.current"
          :loading="switching.pending"
          class="w-full justify-start"
          @click="act(persona)"
        />
      </li>
    </ul>
    <div v-if="actingAs">
      <UButton
        :label="t('huvela.access.personas.leave')"
        icon="i-lucide-undo-2"
        color="neutral"
        variant="ghost"
        :loading="leaving.pending"
        @click="leave"
      />
    </div>
  </div>
</template>
