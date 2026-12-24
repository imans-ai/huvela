<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { lookupAvatar } from './avatar-lookup';

const props = defineProps<{
  personId?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  /** When supplied, the read model already decided: null means initials. */
  photoUrl?: string | null;
}>();

const lookedUp = ref<string>();
const failed = ref<string>();
const source = computed(() => props.photoUrl === undefined ? lookedUp.value : props.photoUrl ?? undefined);
const image = computed(() => failed.value === source.value ? undefined : source.value);

// Keep the server and initial client render consistent. Only fetch for mounted, identified people.
onMounted(() => watch(() => [props.personId, props.photoUrl] as const, ([id, supplied], _previous, cleanup) => {
  lookedUp.value = undefined;
  failed.value = undefined;
  if (!id || supplied !== undefined) return;
  let current = true;
  cleanup(() => {
    current = false;
  });
  void lookupAvatar(id).then((url) => {
    if (current) lookedUp.value = url;
  });
}, { immediate: true }));
</script>

<template>
  <ImansAvatar
    :key="image ?? ''"
    :name="name"
    :size="size"
    :src="image"
    @error="failed = image"
  />
</template>
