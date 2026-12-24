<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { PlayerActivity, PlayerContent, PlayerQuestion, PlayerView } from './player-model';

const props = defineProps<{ enrolmentId: string }>();
const { t } = useI18n();
const query = useHuvelaQuery<{ player: PlayerView }>(() => `/api/huvela/ui/learning/player?enrolmentId=${encodeURIComponent(props.enrolmentId)}`);
type Anchor = { enrolmentId: string; activityKey: string };
type ActivityInput = Anchor & ({ action: 'open' | 'confirm' } | { action: 'submit'; attemptId: string; answers: Record<string, string> });
const activityCommand = useHuvelaCommand<ActivityInput, PlayerView>('POST', '/api/huvela/ui/learning/player-activity');
const startCommand = useHuvelaCommand<Anchor, { id: string; questions: PlayerQuestion[] }>('POST', '/api/huvela/ui/learning/player-attempt');
const selected = ref<string>();
const answers = ref<Record<string, string>>({});
const player = computed(() => query.data?.player);
const active = computed(() => player.value?.state === 'enrolled' || player.value?.state === 'in_progress');
const complete = (item: PlayerActivity) => item.state === 'completed' || item.state === 'passed';
const activity = computed(() => {
  const activities = player.value?.activities ?? [];
  return activities.find(entry => entry.key === selected.value) ?? activities.find(entry => !complete(entry)) ?? activities[0];
});
const required = computed(() => player.value?.activities.filter(entry => entry.required) ?? []);
const pending = computed(() => activityCommand.pending || startCommand.pending);
const message = ref<string>();
const opened = ref<{ key: string; enrolmentId: string; content: PlayerContent }>();
const quiz = ref<{ id: string; questions: PlayerQuestion[] }>();
const content = computed(() => opened.value?.enrolmentId === props.enrolmentId && opened.value?.key === activity.value?.key
  ? opened.value?.content
  : activity.value?.content);
const questions = computed(() => activity.value?.attempt?.id === quiz.value?.id ? quiz.value?.questions : undefined);
watch(() => props.enrolmentId, () => {
  selected.value = undefined;
  opened.value = undefined;
  quiz.value = undefined;
  answers.value = {};
  message.value = undefined;
});

function select(entry: PlayerActivity) {
  selected.value = entry.key;
  opened.value = undefined;
  quiz.value = undefined;
  answers.value = {};
  message.value = undefined;
}

async function act(action: 'open' | 'confirm' | 'start' | 'submit') {
  const entry = activity.value;
  if (!entry || !player.value || pending.value) return;
  selected.value = entry.key;
  message.value = undefined;
  const anchor = { enrolmentId: props.enrolmentId, activityKey: entry.key };
  const options = { expectedVersion: player.value.version, idempotencyKey: crypto.randomUUID() };
  if (action === 'start') {
    const started = await startCommand.run(anchor, options);
    if (started) quiz.value = started;
    message.value = startCommand.message;
  }
  else if (action === 'submit') {
    if (!entry.attempt) return;
    await activityCommand.run({ ...anchor, action, attemptId: entry.attempt.id, answers: { ...answers.value } }, options);
    message.value = activityCommand.message;
  }
  else {
    const changed = await activityCommand.run({ ...anchor, action }, options);
    const revealed = changed?.activities.find(candidate => candidate.key === entry.key);
    if (action === 'open' && revealed) opened.value = { key: entry.key, enrolmentId: anchor.enrolmentId, content: revealed.content };
    message.value = activityCommand.message;
  }
  if (!message.value || activityCommand.failure?.code === 'version_conflict' || startCommand.failure?.code === 'version_conflict') await query.refresh();
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="space-y-5">
        <ImansPageIntro
          icon="i-lucide-graduation-cap"
          :title="data.player.title"
          :description="t('huvela.learning_player.progress', { done: required.filter(complete).length, total: required.length })"
        />
        <p role="status">
          {{ t(`huvela.learning_player.states.${data.player.state}`) }}
        </p>
        <ol class="grid gap-2 @3xl:grid-cols-2">
          <li
            v-for="entry in data.player.activities"
            :key="entry.key"
          >
            <UButton
              color="neutral"
              :variant="entry.key === activity?.key ? 'solid' : 'outline'"
              block
              class="min-h-16 justify-between text-start"
              :aria-pressed="entry.key === activity?.key"
              :disabled="pending"
              @click="select(entry)"
            >
              <span>{{ entry.title }}</span>
              <span class="text-sm">{{ t(`huvela.learning_player.states.${entry.state}`) }}</span>
            </UButton>
          </li>
        </ol>

        <section
          v-if="activity"
          :key="activity.key"
          aria-labelledby="learning-player-activity"
          class="space-y-4"
        >
          <h2 id="learning-player-activity">
            {{ activity.title }}
          </h2>
          <template v-if="activity.content.kind === 'quiz'">
            <p>{{ t('huvela.learning_player.pass_mark', { mark: activity.content.passMark }) }}</p>
            <p v-if="activity.attempt">
              {{ t('huvela.learning_player.attempt', { number: activity.attempt.number, total: activity.content.attempts }) }}
            </p>
            <div
              v-if="activity.attempt?.result"
              aria-live="polite"
              class="space-y-2"
            >
              <p>{{ t(activity.attempt.result.passed ? 'huvela.learning_player.passed_score' : 'huvela.learning_player.failed_score', { correct: activity.attempt.result.correct, total: activity.attempt.result.total }) }}</p>
              <ol class="list-decimal space-y-1 ps-6">
                <li
                  v-for="feedback in activity.attempt.result.feedback"
                  :key="feedback.id"
                >
                  {{ t(feedback.correct ? 'huvela.learning_player.correct' : 'huvela.learning_player.incorrect') }}
                  {{ feedback.text }}
                </li>
              </ol>
            </div>
            <form
              v-if="active && questions && activity.attempt && !activity.attempt.result"
              class="space-y-5"
              @submit.prevent="act('submit')"
            >
              <fieldset
                v-for="question in questions"
                :key="question.id"
                class="space-y-2"
                :disabled="pending"
              >
                <legend class="font-medium">
                  {{ question.prompt }}
                </legend>
                <label
                  v-for="option in question.options"
                  :key="option.id"
                  class="flex min-h-16 items-center gap-3 rounded-md border border-default p-3"
                >
                  <input
                    v-model="answers[question.id]"
                    type="radio"
                    :name="`quiz-${question.id}`"
                    :value="option.id"
                    required
                  >
                  <span>{{ option.label }}</span>
                </label>
              </fieldset>
              <UButton
                type="submit"
                class="min-h-16"
                :loading="pending"
                :label="t('huvela.learning_player.submit')"
              />
            </form>
            <UButton
              v-else-if="active && (!activity.attempt?.result || activity.state === 'retry')"
              class="min-h-16"
              :loading="pending"
              :label="t(activity.state === 'retry' ? 'huvela.learning_player.retry' : activity.attempt ? 'huvela.learning_player.resume' : 'huvela.learning_player.start')"
              @click="act('start')"
            />
          </template>

          <template v-else>
            <UButton
              v-if="active && !opened && (activity.state === 'not_started' || activity.state === 'opened')"
              class="min-h-16"
              :loading="pending"
              :label="t('huvela.learning_player.open')"
              @click="act('open')"
            />
            <p
              v-if="content?.kind === 'text' && content.text"
              class="whitespace-pre-wrap"
            >
              {{ content.text }}
            </p>
            <UButton
              v-if="content?.kind === 'link' && content.url"
              :to="content.url"
              target="_blank"
              rel="noopener noreferrer"
              color="neutral"
              variant="outline"
              class="min-h-16"
              :label="t('huvela.learning_player.open_link')"
            />
            <iframe
              v-if="content?.kind === 'video' && content.url"
              :src="content.url"
              :title="activity.title"
              sandbox="allow-scripts"
              referrerpolicy="no-referrer"
              allowfullscreen
              class="aspect-video w-full"
            />
            <UButton
              v-if="content?.kind === 'document' && content.documentId"
              :to="`/huvela/me/documents/${content.documentId}`"
              color="neutral"
              variant="outline"
              class="min-h-16"
              :label="t('huvela.learning_player.read_document')"
            />
            <UButton
              v-if="active && activity.state === 'opened'"
              class="min-h-16"
              :loading="pending"
              :label="t(activity.content.kind === 'document' ? 'huvela.learning_player.check_acceptance' : 'huvela.learning_player.confirm')"
              @click="act('confirm')"
            />
          </template>
          <ImansFormError
            v-if="message"
            :message="message"
          />
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
