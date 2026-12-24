<script setup lang="ts">
import { ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Separation {
  strict: boolean;
  version: number;
}

const { t } = useI18n();
const confirm = useImansConfirm();
const toast = useToast();
const endpoint = '/api/huvela/ui/climate/comment-separation';
const settings = useHuvelaQuery<Separation>(endpoint);
const save = useHuvelaCommand<{ strict: boolean }, Separation>('POST', endpoint);
const strict = ref(true);
watch(() => settings.data, (data) => {
  strict.value = data?.strict ?? true;
}, { immediate: true });

async function submit() {
  const data = settings.data;
  if (!data || strict.value === data.strict) return;
  const next = strict.value;
  if (!next && !(await confirm({ title: t('huvela.climate.engagement.relax'), description: t('huvela.climate.engagement.relax_help') }))) return;
  if (await save.run({ strict: next }, { expectedVersion: data.version })) {
    toast.add({ title: t('huvela.climate.engagement.saved'), color: 'success' });
    await settings.refresh();
  }
}
</script>

<template>
  <ImansSectionHeader :title="t('huvela.climate.engagement.title')" />
  <HuvelaRegion :query="settings">
    <template #default="{ data }">
      <form
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
        <USwitch
          v-model="strict"
          :label="t('huvela.climate.engagement.separation')"
          :description="t('huvela.climate.engagement.separation_help')"
        />
        <UButton
          type="submit"
          class="self-start"
          :label="t('huvela.climate.surveys.save')"
          :loading="save.pending"
          :disabled="strict === data.strict"
        />
      </form>
    </template>
  </HuvelaRegion>
  <dl class="mt-6 flex flex-col gap-4 text-sm">
    <div>
      <dt class="font-medium">
        {{ t('huvela.climate.engagement.fatigue') }}
      </dt>
      <dd class="text-muted">
        {{ t('huvela.climate.engagement.fatigue_help') }}
      </dd>
    </div>
    <div>
      <dt class="font-medium">
        {{ t('huvela.climate.engagement.share') }}
      </dt>
      <dd class="text-muted">
        {{ t('huvela.climate.engagement.share_help') }}
      </dd>
    </div>
  </dl>
</template>
