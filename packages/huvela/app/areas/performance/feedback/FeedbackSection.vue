<script setup lang="ts">
/**
 * The Feedback section of For me › Growth: what colleagues asked the viewer for (answer or
 * decline), what the viewer received (new items first, opened to be read; archived ones folded
 * away), what they gave, and the requests they made with each invitation's state. "Give feedback"
 * and "Ask for feedback" are always at hand; with nothing yet, the empty state offers them.
 * `?invitation=<id>` (the Inbox's link) opens that answer. One column on a phone; no tables.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import FeedbackCard from './FeedbackCard.vue';
import FeedbackComposer from './FeedbackComposer.vue';
import FeedbackRequestForm from './FeedbackRequestForm.vue';
import { splitReceived } from './model';
import { useDeclineInvitation, useFeedback, useFeedbackRequests } from './queries';
import { type FeedbackItem, type InvitedView, NOTE_MAX } from './types';

const { t } = useI18n();
const route = useRoute();
const toast = useToast();
const format = useTimeFormat();
const feedback = useFeedback();
const requests = useFeedbackRequests();

const composing = ref(false);
const asking = ref(false);
const answering = ref<InvitedView | null>(null);
const editing = ref<FeedbackItem | null>(null);
const declining = ref<InvitedView | null>(null);
const declineOpen = ref(false);
const declineReason = ref('');
const declineError = ref<string | null>(null);
const decline = useDeclineInvitation(() => declining.value?.id ?? '');
const tab = ref('received');

const received = computed(() => splitReceived(feedback.data?.received ?? []));
const given = computed(() => feedback.data?.given ?? []);
const pendingInvitations = computed(() => (requests.data?.invited ?? []).filter(item => item.state === 'pending'));
const asked = computed(() => requests.data?.asked ?? []);
const tabs = computed(() => [
  { value: 'received', label: t('huvela.performance.feedback.section.received', { count: received.value.unread.length + received.value.read.length }) },
  { value: 'given', label: t('huvela.performance.feedback.section.given', { count: given.value.length }) },
  { value: 'requests', label: t('huvela.performance.feedback.section.requests', { count: asked.value.length }) },
]);
const nothingYet = computed(() => feedback.status === 'ready'
  && requests.status !== 'loading'
  && received.value.unread.length + received.value.read.length + received.value.archived.length === 0
  && given.value.length === 0
  && asked.value.length === 0
  && pendingInvitations.value.length === 0);

async function refresh() {
  await Promise.all([feedback.refresh(), requests.refresh()]);
}

function give() {
  answering.value = null;
  editing.value = null;
  composing.value = true;
}

function ask() {
  asking.value = true;
}

function answer(item: InvitedView) {
  editing.value = null;
  answering.value = item;
  composing.value = true;
}

function editItem(item: FeedbackItem) {
  answering.value = null;
  editing.value = item;
  composing.value = true;
}

function startDecline(item: InvitedView) {
  declining.value = item;
  declineReason.value = '';
  declineError.value = null;
  declineOpen.value = true;
}

async function onDecline() {
  const done = await decline.run({ reason: declineReason.value.trim() || null });
  if (done === undefined) {
    declineError.value = decline.message ?? null;
    return;
  }
  declineOpen.value = false;
  toast.add({ title: t('huvela.performance.feedback.invitations.declined'), color: 'success', icon: 'i-lucide-check' });
  await refresh();
}

// The Inbox opens an invitation's answer through `?invitation=<id>`.
watch(() => [route.query.invitation, requests.data] as const, ([wanted]) => {
  if (typeof wanted !== 'string' || composing.value) return;
  const item = pendingInvitations.value.find(entry => entry.id === wanted);
  if (item) answer(item);
}, { immediate: true });

const ROW = 'flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center';
</script>

<template>
  <section
    class="flex flex-col gap-4"
    aria-labelledby="growth-feedback"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2
        id="growth-feedback"
        class="font-heading text-lg font-semibold text-highlighted"
      >
        {{ t('huvela.performance.feedback.section.title') }}
      </h2>
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-message-square-plus"
          :label="t('huvela.performance.feedback.section.give')"
          @click="give"
        />
        <UButton
          icon="i-lucide-message-circle-question"
          color="neutral"
          variant="outline"
          :label="t('huvela.performance.feedback.section.ask')"
          @click="ask"
        />
      </div>
    </div>

    <div
      v-if="pendingInvitations.length > 0"
      class="flex flex-col gap-2"
    >
      <h3 class="font-heading text-base font-medium text-highlighted">
        {{ t('huvela.performance.feedback.invitations.title', { count: pendingInvitations.length }, pendingInvitations.length) }}
      </h3>
      <ul
        role="list"
        class="flex flex-col gap-3"
      >
        <li
          v-for="item in pendingInvitations"
          :key="item.id"
          :class="ROW"
        >
          <span class="min-w-0 flex-1">
            <span class="block text-base text-highlighted">
              {{ item.asker.personId === item.subject.personId
                ? t('huvela.performance.feedback.invitations.about_asker', { asker: item.asker.name ?? t('huvela.performance.feedback.card.someone') })
                : t('huvela.performance.feedback.invitations.about_report', { asker: item.asker.name ?? t('huvela.performance.feedback.card.someone'), subject: item.subject.name ?? t('huvela.performance.feedback.card.someone') }) }}
            </span>
            <span
              v-if="item.prompt"
              class="mt-1 block text-sm text-default"
            >{{ item.prompt }}</span>
            <span class="mt-1 block text-sm text-muted">{{ t('huvela.performance.feedback.invitations.due', { date: format.date(item.dueOn) }) }}</span>
          </span>
          <span class="flex flex-wrap gap-2">
            <UButton
              icon="i-lucide-reply"
              :label="t('huvela.performance.feedback.invitations.answer')"
              @click="answer(item)"
            />
            <UButton
              icon="i-lucide-x"
              color="neutral"
              variant="outline"
              :label="t('huvela.performance.feedback.invitations.decline')"
              @click="startDecline(item)"
            />
          </span>
        </li>
      </ul>
    </div>

    <ImansEmptyState
      v-if="nothingYet"
      icon="i-lucide-messages-square"
      :heading-level="3"
      :title="t('huvela.performance.feedback.section.empty_title')"
      :description="t('huvela.performance.feedback.section.empty_description')"
      :action-label="t('huvela.performance.feedback.section.give')"
      action-icon="i-lucide-message-square-plus"
      :secondary-action="{ label: t('huvela.performance.feedback.section.ask'), icon: 'i-lucide-message-circle-question', onClick: ask }"
      @action="give"
    />

    <HuvelaRegion
      v-else
      :query="feedback"
    >
      <template #default>
        <UTabs
          v-model="tab"
          :items="tabs"
          :content="false"
          class="w-full"
        />
        <div
          v-if="tab === 'received'"
          class="mt-4 flex flex-col gap-3"
        >
          <p
            v-if="received.unread.length + received.read.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.feedback.section.none_received') }}
          </p>
          <FeedbackCard
            v-for="item in [...received.unread, ...received.read]"
            :key="item.id"
            :item="item"
            @changed="refresh"
          />
          <details
            v-if="received.archived.length > 0"
            class="rounded-md border border-default p-4"
          >
            <summary class="min-h-11 cursor-pointer text-sm font-medium text-highlighted">
              {{ t('huvela.performance.feedback.section.archived', { count: received.archived.length }, received.archived.length) }}
            </summary>
            <div class="mt-3 flex flex-col gap-3">
              <FeedbackCard
                v-for="item in received.archived"
                :key="item.id"
                :item="item"
                @changed="refresh"
              />
            </div>
          </details>
        </div>
        <div
          v-else-if="tab === 'given'"
          class="mt-4 flex flex-col gap-3"
        >
          <p
            v-if="given.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.feedback.section.none_given') }}
          </p>
          <FeedbackCard
            v-for="item in given"
            :key="item.id"
            :item="item"
            @changed="refresh"
            @edit="editItem"
          />
        </div>
        <div
          v-else
          class="mt-4 flex flex-col gap-3"
        >
          <p
            v-if="asked.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.performance.feedback.section.none_asked') }}
          </p>
          <article
            v-for="item in asked"
            :key="item.id"
            class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
          >
            <h3 class="font-heading text-base font-medium text-highlighted">
              {{ item.askedAs === 'self' ? t('huvela.performance.feedback.requests.about_me') : t('huvela.performance.feedback.requests.about', { name: item.subject.name ?? t('huvela.performance.feedback.card.someone') }) }}
            </h3>
            <p
              v-if="item.prompt"
              class="text-sm text-default"
            >
              {{ item.prompt }}
            </p>
            <p class="text-sm text-muted">
              {{ t(`huvela.performance.feedback.request_states.${item.state}`) }} · {{ t('huvela.performance.feedback.invitations.due', { date: format.date(item.dueOn) }) }}
            </p>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="invitation in item.invitations"
                :key="invitation.id"
              >
                <span class="text-highlighted">{{ invitation.invitee.name ?? t('huvela.performance.feedback.card.someone') }}</span>
                · {{ t(`huvela.performance.feedback.invitation_states.${invitation.state}`) }}
                <span
                  v-if="invitation.declineReason"
                  class="text-muted"
                > · {{ invitation.declineReason }}</span>
              </li>
            </ul>
          </article>
        </div>
      </template>
    </HuvelaRegion>

    <FeedbackComposer
      v-model:open="composing"
      :invitation="answering"
      :editing="editing"
      @sent="refresh"
    />
    <FeedbackRequestForm
      v-model:open="asking"
      @requested="refresh"
    />
    <ImansFormSlideover
      v-model:open="declineOpen"
      :title="t('huvela.performance.feedback.invitations.decline_title')"
      form-id="performance-feedback-decline"
      :submit-label="t('huvela.performance.feedback.invitations.decline')"
      :loading="decline.pending"
      :dirty="declineReason.trim().length > 0"
    >
      <template #intro>
        {{ t('huvela.performance.feedback.invitations.decline_intro') }}
      </template>
      <form
        id="performance-feedback-decline"
        class="flex flex-col gap-4"
        @submit.prevent="onDecline"
      >
        <ImansFormError
          v-if="declineError"
          :message="declineError"
        />
        <UFormField
          name="reason"
          :label="t('huvela.performance.feedback.invitations.reason')"
        >
          <UTextarea
            v-model="declineReason"
            class="w-full"
            :maxlength="NOTE_MAX"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </section>
</template>
