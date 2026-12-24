<script setup lang="ts">
/**
 * "For me › My privacy": my Voluntary Self-identification for diversity. Each question can stay
 * unanswered, be declined ("prefer not to say") or be answered; nobody else reads my individual
 * answers, not my manager and not HR. I can withdraw my consent, which clears every answer at once.
 * Large radio groups, one question per block, so it works on a phone.
 */
import { reactive, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useMySelfIdentification, useRecordSelfIdentification, useWithdrawSelfIdentification } from './queries';
import type { SelfIdentification, SelfIdentificationQuestion } from './types';

const { t } = useI18n();
const identification = useMySelfIdentification();
const record = useRecordSelfIdentification();
const withdraw = useWithdrawSelfIdentification();

/** One choice per question: `not_asked`, `declined` or `value:<option>`. */
const choices = reactive<Partial<Record<SelfIdentificationQuestion, string>>>({});
const confirmingWithdrawal = ref(false);
const saved = ref(false);
const formError = ref<string | null>(null);

function load(data: SelfIdentification | undefined) {
  if (!data) return;
  for (const item of data.items) {
    choices[item.question] = item.answer.state === 'value' ? `value:${item.answer.value}` : item.answer.state;
  }
}

watch(() => identification.data, load, { immediate: true });

const itemsOf = (question: SelfIdentificationQuestion, options: readonly string[]) => [
  ...options.map(option => ({ value: `value:${option}`, label: t(`huvela.people.identity_protected.self.options.${question}.${option}`) })),
  { value: 'declined', label: t('huvela.people.identity_protected.self.declined') },
  { value: 'not_asked', label: t('huvela.people.identity_protected.self.not_answered') },
];

async function onSave(data: SelfIdentification) {
  saved.value = false;
  const answers = data.items.map((item) => {
    const choice = choices[item.question] ?? 'not_asked';
    if (choice.startsWith('value:')) return { question: item.question, answer: 'value' as const, value: choice.slice('value:'.length) };
    return { question: item.question, answer: choice === 'declined' ? 'declined' as const : 'not_asked' as const, value: null };
  });
  const result = await record.run({ answers }, { expectedVersion: data.version });
  if (!result) {
    formError.value = record.message ?? null;
    return;
  }
  formError.value = null;
  saved.value = true;
  await identification.refresh();
}

async function onWithdraw(data: SelfIdentification) {
  const result = await withdraw.run({}, { expectedVersion: data.version });
  if (!result) {
    formError.value = withdraw.message ?? null;
    return;
  }
  confirmingWithdrawal.value = false;
  formError.value = null;
  await identification.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.people.identity_protected.self.title')"
      :description="t('huvela.people.identity_protected.self.description')"
    />
    <HuvelaRegion :query="identification">
      <template #default="{ data }">
        <form
          class="flex flex-col gap-6"
          @submit.prevent="onSave(data)"
        >
          <p
            v-if="data.withdrawnAt"
            class="text-sm text-muted"
            role="status"
          >
            {{ t('huvela.people.identity_protected.self.withdrawn') }}
          </p>
          <UFormField
            v-for="item in data.items"
            :key="item.question"
            :name="item.question"
            :label="t(`huvela.people.identity_protected.self.questions.${item.question}`)"
          >
            <URadioGroup
              v-model="choices[item.question]"
              :items="itemsOf(item.question, item.options)"
            />
          </UFormField>
          <ImansFormError :message="formError" />
          <p
            v-if="saved"
            class="text-sm text-success"
            role="status"
          >
            {{ t('huvela.people.identity_protected.self.saved') }}
          </p>
          <div class="flex flex-wrap gap-3">
            <UButton
              type="submit"
              :label="t('huvela.people.identity_protected.self.save')"
              :loading="record.pending"
            />
            <UButton
              v-if="!confirmingWithdrawal"
              color="neutral"
              variant="outline"
              :label="t('huvela.people.identity_protected.self.withdraw')"
              @click="confirmingWithdrawal = true"
            />
          </div>
          <div
            v-if="confirmingWithdrawal"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
            role="alertdialog"
            :aria-label="t('huvela.people.identity_protected.self.withdraw')"
          >
            <p class="text-highlighted">
              {{ t('huvela.people.identity_protected.self.withdraw_confirm') }}
            </p>
            <div class="flex flex-wrap gap-3">
              <UButton
                color="error"
                :label="t('huvela.people.identity_protected.self.withdraw_submit')"
                :loading="withdraw.pending"
                @click="onWithdraw(data)"
              />
              <UButton
                color="neutral"
                variant="ghost"
                :label="t('huvela.people.identity_protected.self.keep')"
                @click="confirmingWithdrawal = false"
              />
            </div>
          </div>
        </form>
      </template>
    </HuvelaRegion>
  </section>
</template>
