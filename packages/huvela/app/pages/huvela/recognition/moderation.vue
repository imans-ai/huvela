<script setup lang="ts">
/**
 * Recognition moderation (`/huvela/recognition/moderation`): the reported Recognitions, oldest
 * report first, each with its reasons and the 72-hour target (overdue ones say so in words, not
 * only in colour); the moderator hides one with a reason (the author is told) or keeps it.
 * Reporters are never named. Below, what was hidden in the last 90 days with its reason; the
 * message goes 90 days after it was hidden. One column on a phone.
 */
import { ref } from 'vue';
import { RecognitionCard, type ReportedItem, useModerationQueue, useRecognitionCommands } from '../../../areas/recognition';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recognition.nav.wall', to: '/huvela/recognition' }, { labelKey: 'huvela.recognition.nav.moderation' }],
  permission: 'huvela.recognition.moderate',
});

const { t } = useI18n();
const toast = useToast();
const format = useTimeFormat();
const queue = useModerationQueue();
const formId = 'recognition-moderation-form';
const deciding = ref<ReportedItem | null>(null);
const decision = ref<'hide' | 'keep'>('hide');
const reason = ref('');
const formError = ref<string | null>(null);
const open = ref(false);
const commands = useRecognitionCommands(() => deciding.value?.recognition.id ?? '');

function decide(item: ReportedItem, choice: 'hide' | 'keep') {
  deciding.value = item;
  decision.value = choice;
  reason.value = '';
  formError.value = null;
  open.value = true;
}

async function onSubmit() {
  if (!deciding.value) return;
  const done = await commands.moderate.run({ decision: decision.value, reason: reason.value.trim() });
  if (!done) {
    formError.value = commands.moderate.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: decision.value === 'hide' ? t('huvela.recognition.moderation.hidden') : t('huvela.recognition.moderation.kept'), color: 'success', icon: 'i-lucide-check' });
  await queue.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-recognition-moderation"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-shield-alert"
        :title="t('huvela.recognition.nav.moderation')"
        :description="t('huvela.recognition.moderation.description')"
      />
    </template>
    <HuvelaRegion
      :query="queue"
      :empty="{ icon: 'i-lucide-shield-check', title: t('huvela.recognition.moderation.empty.title'), description: t('huvela.recognition.moderation.empty.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section
            class="flex flex-col gap-2"
            :aria-label="t('huvela.recognition.moderation.reported')"
          >
            <ImansSectionHeader :title="t('huvela.recognition.moderation.reported')" />
            <p
              v-if="data.reported.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.recognition.moderation.none_reported') }}
            </p>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.reported"
                :key="item.recognition.id"
                class="flex flex-col gap-2 pb-4"
              >
                <RecognitionCard
                  :card="item.recognition"
                  :actions="false"
                />
                <ul class="flex flex-col gap-1 text-sm">
                  <li
                    v-for="(entry, index) in item.reasons"
                    :key="index"
                  >
                    <span class="font-medium text-highlighted">{{ t(`huvela.recognition.report.reasons.${entry.reason}`) }}</span>
                    <span v-if="entry.note"> · {{ entry.note }}</span>
                    <span class="text-muted"> · {{ format.instant(entry.reportedAt, { dateStyle: 'medium', timeStyle: 'short' }) }}</span>
                  </li>
                </ul>
                <UBadge
                  class="self-start"
                  :label="item.overdue ? t('huvela.recognition.moderation.overdue', { at: format.instant(item.dueAt, { dateStyle: 'medium', timeStyle: 'short' }) }) : t('huvela.recognition.moderation.due', { at: format.instant(item.dueAt, { dateStyle: 'medium', timeStyle: 'short' }) })"
                  :icon="item.overdue ? 'i-lucide-alarm-clock-off' : 'i-lucide-alarm-clock'"
                  :color="item.overdue ? 'error' : 'neutral'"
                  variant="subtle"
                />
                <div class="flex flex-wrap gap-2">
                  <UButton
                    icon="i-lucide-eye-off"
                    color="error"
                    :label="t('huvela.recognition.moderation.hide')"
                    @click="decide(item, 'hide')"
                  />
                  <UButton
                    icon="i-lucide-check"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.recognition.moderation.keep')"
                    @click="decide(item, 'keep')"
                  />
                </div>
              </li>
            </ul>
          </section>
          <section
            class="flex flex-col gap-2"
            :aria-label="t('huvela.recognition.moderation.recently_hidden')"
          >
            <ImansSectionHeader
              :title="t('huvela.recognition.moderation.recently_hidden')"
              :description="t('huvela.recognition.moderation.recently_hidden_help')"
            />
            <p
              v-if="data.hidden.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.recognition.moderation.none_hidden') }}
            </p>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="item in data.hidden"
                :key="item.id"
                class="flex flex-col gap-1 py-3 text-sm"
              >
                <span class="font-medium text-highlighted">{{ item.reason }}</span>
                <span
                  v-if="item.hiddenAt"
                  class="text-muted"
                >{{ format.instant(item.hiddenAt, { dateStyle: 'medium' }) }}</span>
                <span>{{ item.message ?? t('huvela.recognition.card.message_removed') }}</span>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="decision === 'hide' ? t('huvela.recognition.moderation.hide_title') : t('huvela.recognition.moderation.keep_title')"
      :form-id="formId"
      :submit-label="decision === 'hide' ? t('huvela.recognition.moderation.hide') : t('huvela.recognition.moderation.keep')"
      :loading="commands.moderate.pending"
      :dirty="reason.trim().length > 0"
    >
      <template #intro>
        {{ decision === 'hide' ? t('huvela.recognition.moderation.hide_intro') : t('huvela.recognition.moderation.keep_intro') }}
      </template>
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="onSubmit"
      >
        <ImansFormError
          v-if="formError"
          :message="formError"
        />
        <UFormField
          name="reason"
          :label="t('huvela.recognition.moderation.reason')"
          required
        >
          <UTextarea
            v-model="reason"
            class="w-full"
            :maxlength="500"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </ImansPage>
</template>
