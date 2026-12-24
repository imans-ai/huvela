<script setup lang="ts">
import { ref } from 'vue';
import { localized } from './form-model';
import { useRaterCommands } from './queries';
import type { ReviewView } from './types';

const props = defineProps<{ reviewId: string; input: NonNullable<ReviewView['anonymous']> }>();
const emit = defineEmits<{ changed: [] }>();
const { t, locale } = useI18n();
const { redact } = useRaterCommands(() => props.reviewId, '');
const target = ref('');
const open = ref(false);
const reason = ref('');

function prepare(handle: string): void {
  target.value = handle;
  reason.value = '';
  open.value = true;
}

async function submit(): Promise<void> {
  if (!reason.value.trim()) return;
  if (await redact.run({ handle: target.value, reason: reason.value.trim() })) {
    open.value = false;
    emit('changed');
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <h3 class="font-heading text-base font-semibold text-highlighted">
      {{ t('huvela.performance.anonymous.input') }}
    </h3>
    <p
      v-if="input.cut === 'none'"
      class="text-sm text-muted"
    >
      {{ t('huvela.performance.anonymous.insufficient', { minimum: input.minGroupSize }) }}
    </p>
    <section
      v-for="group in input.groups"
      :key="group.relations.join(':')"
      class="flex flex-col gap-2"
    >
      <h4 class="font-heading text-sm font-semibold text-highlighted">
        {{ input.cut === 'pooled' ? t('huvela.performance.anonymous.pooled') : t(`huvela.performance.relations.${group.relations[0]}`) }}
      </h4>
      <p>{{ t('huvela.performance.anonymous.answered', group.responses) }}</p>
      <ul role="list">
        <li
          v-for="item in group.items"
          :key="item.item"
        >
          {{ localized(input.items[item.item] ?? {}, locale) }} · {{ item.suppressed ? t('huvela.performance.anonymous.hidden') : item.distribution?.map((entry) => `${entry.value}: ${entry.count}`).join(' · ') }}
        </li>
      </ul>
    </section>
    <ul
      v-if="input.texts.length"
      role="list"
      class="flex flex-col gap-3"
    >
      <li
        v-for="comment in input.texts"
        :key="comment.handle"
        class="flex flex-col gap-2"
      >
        <span class="whitespace-pre-line">{{ comment.text }}</span>
        <UButton
          v-if="input.canRedact"
          class="min-h-16 self-start"
          variant="outline"
          :label="t('huvela.performance.anonymous.redact')"
          @click="prepare(comment.handle)"
        />
      </li>
    </ul>
    <ImansFormSlideover
      v-model:open="open"
      form-id="performance-redaction"
      :title="t('huvela.performance.anonymous.redact')"
      :submit-label="t('huvela.performance.anonymous.redact')"
      :dirty="!!reason"
      :loading="redact.pending"
    >
      <UForm
        id="performance-redaction"
        :state="{ reason }"
        @submit="submit"
      >
        <UFormField
          name="reason"
          :label="t('huvela.performance.anonymous.redactReason')"
          required
        >
          <UTextarea
            v-model="reason"
            class="w-full"
            :maxlength="1000"
          />
        </UFormField>
        <ImansFormError :message="redact.message ?? null" />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
