<script setup lang="ts">
/**
 * The Read Confirmation at an enrolled kiosk (`/huvela/kiosk/confirmations`): the worker types
 * their registration number (or scans their badge) and PIN, sees what they still have to confirm,
 * reads one and confirms it. Large type and large targets, one column.
 *
 * The kiosk keeps no session: the number and PIN stay in this page's memory for the sitting and
 * go with every call, and are forgotten on "Finish" or after a minute without a touch. Looking
 * records nothing; a confirmation here also counts as having opened the announcement. A refusal of
 * the PIN is shown with what else the worker can do.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { useTimeFormat } from '../../../kernel/time';
import { useKioskConfirm, useKioskConfirmations } from './queries';
import { KIOSK_IDLE_SECONDS } from './rotation';
import type { KioskAnnouncement, KioskRefusal } from './types';

const { t, locale } = useI18n();
const format = useTimeFormat();

type Step = 'identify' | 'list' | 'read';

interface WorkerState {
  code: string;
  pin: string;
}

const worker = reactive<WorkerState>({ code: '', pin: '' });
const step = ref<Step>('identify');
const items = ref<readonly KioskAnnouncement[]>([]);
const selected = ref<KioskAnnouncement | null>(null);
const refusal = ref<KioskRefusal | null>(null);
const confirmedTitle = ref<string | null>(null);

const list = useKioskConfirmations();
const confirm = useKioskConfirm(() => selected.value?.publicationId ?? '');
const failure = computed(() => list.message ?? confirm.message ?? null);

function finish() {
  worker.code = '';
  worker.pin = '';
  items.value = [];
  selected.value = null;
  refusal.value = null;
  confirmedTitle.value = null;
  step.value = 'identify';
}

async function identify() {
  refusal.value = null;
  confirmedTitle.value = null;
  const answer = await list.run({ code: worker.code, pin: worker.pin, locale: locale.value });
  if (!answer) return;
  if (answer.outcome === 'refused') {
    refusal.value = answer;
    worker.pin = '';
    return;
  }
  items.value = answer.items;
  step.value = 'list';
}

function open(item: KioskAnnouncement) {
  confirmedTitle.value = null;
  selected.value = item;
  step.value = 'read';
}

async function onConfirm() {
  const item = selected.value;
  if (!item) return;
  const answer = await confirm.run(
    { code: worker.code, pin: worker.pin, version: item.versionNumber, variant: item.locale, locale: locale.value },
    { expectedVersion: item.requestVersion },
  );
  if (!answer) return;
  if (answer.state === 'refused') {
    finish();
    refusal.value = answer;
    return;
  }
  items.value = items.value.filter(entry => entry.publicationId !== item.publicationId);
  confirmedTitle.value = item.title;
  selected.value = null;
  step.value = 'list';
}

let idle: ReturnType<typeof setTimeout> | null = null;

function touched() {
  if (idle) clearTimeout(idle);
  idle = setTimeout(finish, KIOSK_IDLE_SECONDS * 1000);
}

onMounted(() => {
  window.addEventListener('pointerdown', touched);
  window.addEventListener('keydown', touched);
  touched();
});

onBeforeUnmount(() => {
  if (idle) clearTimeout(idle);
  window.removeEventListener('pointerdown', touched);
  window.removeEventListener('keydown', touched);
});
</script>

<template>
  <div class="flex flex-col gap-8 text-lg">
    <ImansFormError
      v-if="failure"
      :message="failure"
    />

    <form
      v-if="step === 'identify'"
      class="flex flex-col gap-6"
      @submit.prevent="identify"
    >
      <p class="text-xl">
        {{ t('huvela.intranet.screens.kiosk.intro') }}
      </p>
      <UFormField
        :label="t('huvela.intranet.screens.kiosk.code')"
        name="code"
        size="xl"
      >
        <UInput
          v-model="worker.code"
          class="w-full"
          size="xl"
          autocomplete="off"
          autofocus
        />
      </UFormField>
      <UFormField
        :label="t('huvela.intranet.screens.kiosk.pin')"
        name="pin"
        size="xl"
      >
        <UInput
          v-model="worker.pin"
          class="w-full"
          size="xl"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          :maxlength="6"
        />
      </UFormField>
      <div
        v-if="refusal"
        class="flex flex-col gap-2 rounded-md border border-default bg-elevated p-4"
        role="alert"
      >
        <p class="font-medium">
          {{ t(refusal.i18nKey) }}
        </p>
        <p
          v-if="refusal.attemptsLeft !== null"
          class="text-muted"
        >
          {{ t('huvela.intranet.screens.kiosk.attempts_left', { count: refusal.attemptsLeft }, refusal.attemptsLeft) }}
        </p>
        <p
          v-if="refusal.until"
          class="text-muted"
        >
          {{ t('huvela.intranet.screens.kiosk.locked_until', { time: format.instant(refusal.until, { timeStyle: 'short' }) }) }}
        </p>
        <ul
          v-if="refusal.fallback.length > 0"
          class="flex flex-col gap-1 text-muted"
        >
          <li
            v-for="option in refusal.fallback"
            :key="option"
          >
            {{ t(`huvela.devices.fallbacks.${option}`) }}
          </li>
        </ul>
      </div>
      <UButton
        type="submit"
        block
        size="xl"
        icon="i-lucide-log-in"
        :loading="list.pending"
        :disabled="worker.code.trim() === '' || worker.pin === ''"
        :label="t('huvela.intranet.screens.kiosk.continue')"
      />
    </form>

    <section
      v-else-if="step === 'list'"
      class="flex flex-col gap-6"
      :aria-label="t('huvela.intranet.screens.kiosk.list_title')"
    >
      <p
        v-if="confirmedTitle"
        class="rounded-md border border-default bg-elevated p-4"
        role="status"
      >
        <UIcon
          name="i-lucide-circle-check"
          class="mr-2 align-middle"
        />
        {{ t('huvela.intranet.screens.kiosk.confirmed', { title: confirmedTitle }) }}
      </p>
      <h2 class="font-heading text-3xl font-semibold text-highlighted">
        {{ items.length > 0 ? t('huvela.intranet.screens.kiosk.pending', { count: items.length }, items.length) : t('huvela.intranet.screens.kiosk.all_done') }}
      </h2>
      <ul
        v-if="items.length > 0"
        class="flex flex-col gap-3"
      >
        <li
          v-for="item in items"
          :key="item.publicationId"
        >
          <UButton
            block
            size="xl"
            variant="outline"
            color="neutral"
            class="min-h-16 justify-between text-left"
            trailing-icon="i-lucide-chevron-right"
            @click="open(item)"
          >
            <span class="flex flex-col gap-1">
              <span class="text-xl font-medium">{{ item.title }}</span>
              <span class="text-base text-muted">{{ t('huvela.intranet.screens.kiosk.due', { date: format.date(item.dueOn, { dateStyle: 'long' }) }) }}</span>
            </span>
          </UButton>
        </li>
      </ul>
      <UButton
        block
        size="xl"
        variant="outline"
        color="neutral"
        icon="i-lucide-log-out"
        :label="t('huvela.intranet.screens.kiosk.finish')"
        @click="finish"
      />
    </section>

    <article
      v-else-if="selected"
      class="flex flex-col gap-6"
    >
      <p class="rounded-md border border-default bg-elevated p-4">
        {{ selected.shared ? t('huvela.intranet.announcements.notice.shared') : t('huvela.intranet.announcements.notice.confirmed_only') }}
      </p>
      <header class="flex flex-col gap-2">
        <h2 class="font-heading text-3xl font-semibold text-highlighted">
          {{ selected.title }}
        </h2>
        <p class="text-muted">
          {{ selected.issuer ?? '—' }}
        </p>
        <p
          v-if="selected.fallback"
          class="text-muted"
        >
          {{ t('huvela.intranet.screens.kiosk.fallback') }}
        </p>
      </header>
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
      <div
        class="flex flex-col gap-4 text-xl leading-relaxed"
        v-html="imansSanitizeRichText(selected.bodyHtml)"
      />
      <p
        v-if="selected.policyLinked"
        class="text-muted"
      >
        {{ t('huvela.intranet.screens.kiosk.policy_elsewhere') }}
      </p>
      <div class="sticky bottom-0 flex flex-col gap-3 border-t border-default bg-default py-4">
        <UButton
          block
          size="xl"
          icon="i-lucide-check"
          :loading="confirm.pending"
          :label="t('huvela.intranet.screens.kiosk.confirm')"
          @click="onConfirm"
        />
        <UButton
          block
          size="xl"
          variant="outline"
          color="neutral"
          icon="i-lucide-arrow-left"
          :label="t('huvela.intranet.screens.kiosk.back')"
          @click="step = 'list'"
        />
      </div>
    </article>
  </div>
</template>
