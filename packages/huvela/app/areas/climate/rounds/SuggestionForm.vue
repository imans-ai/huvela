<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { type Topic, suggestionTopics, useSpeakUp, useSubmitSuggestion } from './listening';

const { t } = useI18n();
const doors = useSpeakUp();
const submit = useSubmitSuggestion();
const text = ref('');
const topic = ref<Topic | 'none'>('none');
const accepted = ref(false);
const options = computed(() => [{ value: 'none' as const, label: t('huvela.climate.listening.no_topic') },
  ...suggestionTopics.map(value => ({ value, label: t(`huvela.climate.listening.topics.${value}`) }))]);

async function send() {
  if (submit.pending) return;
  const result = await submit.run({ text: text.value, ...(topic.value === 'none' ? {} : { topic: topic.value }) });
  if (result) {
    accepted.value = true;
    text.value = '';
    topic.value = 'none';
  }
}
</script>

<template>
  <HuvelaRegion :query="doors">
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <UAlert
          color="neutral"
          icon="i-lucide-shield-check"
          :title="t('huvela.climate.listening.privacy')"
          :description="t('huvela.climate.listening.warning')"
        />
        <UAlert
          v-if="accepted"
          color="success"
          :description="t('huvela.climate.listening.accepted')"
        />
        <UAlert
          v-else-if="!data.boxOpen"
          color="neutral"
          :description="t('huvela.climate.listening.errors.box_not_configured')"
        />
        <form
          v-else
          class="flex flex-col gap-4"
          @submit.prevent="send"
        >
          <ImansFormError
            v-if="submit.message"
            :message="submit.message"
          />
          <UFormField
            :label="t('huvela.climate.listening.question')"
            name="text"
            required
          >
            <UTextarea
              v-model="text"
              class="w-full"
              :maxlength="1000"
              :rows="5"
              required
            />
          </UFormField>
          <UFormField
            :label="t('huvela.climate.listening.topic')"
            name="topic"
          >
            <USelect
              v-model="topic"
              :items="options"
              class="w-full"
            />
          </UFormField>
          <UButton
            type="submit"
            class="min-h-16 self-start"
            :label="t('huvela.climate.listening.send')"
            :loading="submit.pending"
            :disabled="!text.trim()"
          />
        </form>
      </div>
    </template>
  </HuvelaRegion>
</template>
