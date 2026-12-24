<script setup lang="ts">
/**
 * Chooses the saved Audience a policy's member list is taken from: its latest version is what the
 * policy stores, and its members on the day of each publication are asked to accept. Needs
 * `huvela.audiences.use` (the form shows it only then). An Audience addresses people; it grants
 * nothing.
 */
import { computed } from 'vue';
import { useNamedAudiences } from '../audience';
import type { AudienceRef } from './acceptance';

const props = defineProps<{
  /** The form field's error, if any. */
  error?: string;
}>();
const chosen = defineModel<AudienceRef | null>({ default: null });

const { t } = useI18n();
const audiences = useNamedAudiences();
const items = computed(() => (audiences.data ?? [])
  .filter(item => item.archivedAt === null)
  .map(item => ({ value: item.id, label: item.name })));
const selected = computed<string | undefined>({
  get: () => chosen.value?.audienceId,
  set: (id) => {
    const found = (audiences.data ?? []).find(item => item.id === id);
    chosen.value = found ? { audienceId: found.id, version: found.latestVersion } : null;
  },
});
</script>

<template>
  <UFormField
    name="audience"
    :label="t('huvela.acceptance.policy_form.saved_audience')"
    :description="t('huvela.acceptance.policy_form.saved_audience_help')"
    :error="props.error"
  >
    <USelect
      v-model="selected"
      class="w-full"
      :items="items"
      :loading="audiences.status === 'loading'"
      :placeholder="t('huvela.acceptance.policy_form.saved_audience_placeholder')"
    />
  </UFormField>
</template>
