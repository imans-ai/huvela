<script setup lang="ts">
/**
 * "Start a Movement" for one relationship: a button that opens the Movement form. For HR on the
 * Person Record and for a manager on the page of one of their reports (where the form offers only
 * the types a manager may start). Shown only with `huvela.movements.request` or
 * `huvela.movements.manage`; the server still decides whether this viewer may propose for this
 * relationship.
 */
import { computed, ref } from 'vue';
import MovementForm from './MovementForm.vue';
import type { MovementDetail, MovementFormMode } from './types';

const props = defineProps<{ relationshipId: string }>();
const emit = defineEmits<{ saved: [movement: MovementDetail] }>();

const { t } = useI18n();
const session = useImansSession();
const open = ref(false);
const visible = computed(() => session.can('huvela.movements.request') || session.can('huvela.movements.manage'));
const mode = computed<MovementFormMode>(() => ({ kind: 'new', relationshipId: props.relationshipId }));
</script>

<template>
  <template v-if="visible">
    <UButton
      :label="t('huvela.people.movements_engine.start')"
      icon="i-lucide-arrow-right-left"
      color="neutral"
      variant="outline"
      @click="open = true"
    />
    <MovementForm
      v-model:open="open"
      :mode="mode"
      @saved="emit('saved', $event)"
    />
  </template>
</template>
