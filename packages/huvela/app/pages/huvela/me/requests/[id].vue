<script setup lang="ts">
/**
 * One of my Service Requests (`/huvela/me/requests/[id]`): its protocol and state in plain words,
 * what I asked, the conversation with the Desk in order, a box to write to the Desk while the
 * request is active, and "cancel" before it is resolved. Never an Internal Note, a hold reason or
 * the Desk's resolution code: the requester lens does not carry them. Phone first: one column, the
 * composer below the thread, buttons full width.
 */
import { computed, ref } from 'vue';
import {
  RequestThread, answerText, deskServiceName, localDate, localized, requesterStateColor, useMyRequestActions, useMyServiceRequest,
} from '../../../../areas/services';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.services.nav.my_requests', to: '/huvela/me/requests' }, { labelKey: 'huvela.services.breadcrumbs.request' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const route = useRoute();
const id = computed(() => String(route.params.id ?? ''));
const request = useMyServiceRequest(id);
const actions = useMyRequestActions(id);
const body = ref('');
const failure = ref<string | null>(null);
const reason = ref('');
const comment = ref('');

async function reopenRequest() {
  const data = request.data;
  if (!data) return;
  const done = await actions.reopen.run({ reason: reason.value }, { expectedVersion: data.version });
  failure.value = done ? null : actions.reopen.message ?? null;
  if (done) {
    reason.value = '';
    await request.refresh();
  }
}

async function rateRequest(value: 'satisfied' | 'not_satisfied') {
  const data = request.data;
  if (!data) return;
  const done = await actions.rate.run({ value, comment: comment.value }, { expectedVersion: data.version });
  failure.value = done ? null : actions.rate.message ?? null;
  if (done) {
    comment.value = '';
    await request.refresh();
  }
}

async function send() {
  const loaded = request.data;
  if (!loaded) return;
  failure.value = null;
  const done = await actions.reply.run({ body: body.value }, { expectedVersion: loaded.version });
  if (!done) {
    failure.value = actions.reply.message ?? null;
    return;
  }
  body.value = '';
  toast.add({ title: t('huvela.services.requests.mine.sent'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}

async function cancelRequest() {
  const loaded = request.data;
  if (!loaded) return;
  const accepted = await confirm({
    title: t('huvela.services.requests.mine.cancel_title', { protocol: loaded.protocol }),
    description: t('huvela.services.requests.mine.cancel_description'),
    confirmLabel: t('huvela.services.requests.mine.cancel'),
    destructive: true,
  });
  if (!accepted) return;
  const done = await actions.cancel.run({}, { expectedVersion: loaded.version });
  if (!done) {
    failure.value = actions.cancel.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.services.requests.mine.cancelled'), color: 'success', icon: 'i-lucide-check' });
  await request.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-requests-id"
    width="medium"
  >
    <HuvelaRegion
      :query="request"
      :not-found="{
        icon: 'i-lucide-ticket',
        title: t('huvela.services.requests.mine.not_found.title'),
        description: t('huvela.services.requests.mine.not_found.description'),
      }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-col gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="font-heading text-xl font-medium text-highlighted">
                {{ data.restricted ? t('huvela.services.requests.desk.confidential_service') : deskServiceName(data.labels, locale, t) }}
              </h2>
              <UBadge
                :color="requesterStateColor(data.state)"
                variant="subtle"
                :label="t(`huvela.services.requests.states.${data.state}`)"
              />
            </div>
            <p class="text-sm text-muted">
              {{ t('huvela.services.requests.mine.protocol', { protocol: data.protocol }) }}
              · {{ t('huvela.services.requests.mine.submitted', { date: localDate(data.submittedAt, locale) }) }}
              <template v-if="data.resolvedAt">
                · {{ t('huvela.services.requests.mine.resolved_on', { date: localDate(data.resolvedAt, locale) }) }}
              </template>
            </p>
          </header>
          <p
            v-if="data.expectedBy"
            class="text-sm text-muted"
          >
            {{ t('huvela.services.levels.expected', { date: localDate(data.expectedBy, locale) }) }}
          </p>
          <p
            v-else-if="data.stillWorking"
            class="text-sm text-muted"
          >
            {{ t('huvela.services.levels.still_working', { date: localDate(data.updatedAt, locale) }) }}
          </p>
          <NuxtLink
            v-if="data.followUpOf"
            class="flex min-h-16 items-center underline"
            :to="`/huvela/me/requests/${data.followUpOf}`"
          >
            {{ t('huvela.services.levels.previous_request') }}
          </NuxtLink>
          <UAlert
            v-if="data.aboutYou"
            color="info"
            variant="subtle"
            icon="i-lucide-info"
            :description="t('huvela.services.requests.mine.about_you')"
          />
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="data.aboutYou ? t('huvela.services.requests.mine.about_you_answers') : t('huvela.services.requests.mine.answers')" />
            <dl class="flex flex-col gap-3">
              <div
                v-for="item in data.answers"
                :key="item.id"
                class="flex flex-col gap-1"
              >
                <dt class="text-sm text-muted">
                  {{ localized(item.text, locale) }}
                </dt>
                <dd class="text-sm whitespace-pre-line text-default">
                  {{ answerText(item, locale) ?? t('huvela.services.requests.mine.not_answered') }}
                </dd>
              </div>
            </dl>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.services.requests.mine.conversation')" />
            <RequestThread
              v-if="data.messages.length > 0"
              :messages="data.messages"
              lens="requester"
            />
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.services.requests.mine.no_messages') }}
            </p>
          </section>
          <ImansFormError
            v-if="failure"
            :message="failure"
          />
          <form
            v-if="data.canReopen"
            class="flex flex-col gap-3"
            @submit.prevent="reopenRequest"
          >
            <UFormField
              name="reason"
              :label="t('huvela.services.levels.reopen_reason')"
              :description="data.reopenThrough ? t('huvela.services.levels.reopen_until', { date: localDate(data.reopenThrough, locale) }) : undefined"
            >
              <UTextarea
                v-model="reason"
                class="w-full"
                :maxlength="5000"
              />
            </UFormField>
            <UButton
              type="submit"
              class="min-h-16"
              :disabled="!reason.trim()"
              :loading="actions.reopen.pending"
              :label="t('huvela.services.levels.reopen')"
            />
          </form>
          <section
            v-if="data.canRate"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t('huvela.services.levels.rate')" />
            <UFormField
              name="comment"
              :label="t('huvela.services.levels.comment')"
              :description="t('huvela.services.levels.rating_hint')"
            >
              <UTextarea
                v-model="comment"
                class="w-full"
                :maxlength="500"
              />
            </UFormField>
            <div class="flex flex-col gap-2 @3xl:flex-row">
              <UButton
                v-for="value in (['satisfied', 'not_satisfied'] as const)"
                :key="value"
                class="min-h-16"
                variant="outline"
                :disabled="actions.rate.pending"
                :label="t(`huvela.services.levels.${value}`)"
                @click="rateRequest(value)"
              />
            </div>
          </section>
          <UButton
            v-if="data.canFollowUp"
            class="min-h-16"
            :to="{ path: `/huvela/me/services/${data.serviceKey}`, query: { followUp: data.id, version: data.version } }"
            :label="t('huvela.services.levels.follow_up')"
          />
          <form
            v-if="data.canReply"
            class="flex flex-col gap-3"
            @submit.prevent="send"
          >
            <UFormField
              name="body"
              :label="t('huvela.services.requests.mine.write')"
            >
              <UTextarea
                v-model="body"
                class="w-full"
                :rows="3"
                :maxlength="5000"
                autoresize
              />
            </UFormField>
            <div class="flex flex-col gap-3 @3xl:flex-row @3xl:justify-between">
              <UButton
                v-if="data.canCancel"
                variant="outline"
                color="neutral"
                icon="i-lucide-x"
                :label="t('huvela.services.requests.mine.cancel')"
                :loading="actions.cancel.pending"
                block
                class="@3xl:w-auto"
                @click="cancelRequest"
              />
              <UButton
                type="submit"
                icon="i-lucide-send"
                :label="t('huvela.services.requests.mine.send')"
                :loading="actions.reply.pending"
                :disabled="body.trim() === ''"
                block
                class="@3xl:w-auto"
              />
            </div>
          </form>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
