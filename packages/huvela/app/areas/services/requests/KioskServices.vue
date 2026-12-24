<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive } from 'vue';
import { describeFailure, useScreensFetch } from '../../../kernel/screens';
import { type FormState, answersOf, formState, localized, missingAnswers } from './form';
import { kioskSession } from './kiosk-session';
import ServiceFormFields from './ServiceFormFields.vue';
import type { FormItem, LocalizedText, RequesterState } from './types';

interface Service {
  readonly key: string;
  readonly labels: LocalizedText;
  readonly summaries: LocalizedText;
  readonly form: readonly FormItem[];
  readonly version: number;
}

interface Request {
  readonly protocol: string;
  readonly labels: LocalizedText;
  readonly state: RequesterState;
  readonly collectLetter: boolean;
  readonly replies: readonly string[];
}

interface Refusal {
  readonly outcome: 'refused';
  readonly i18nKey: string;
  readonly fallback: readonly string[];
}

interface Sitting {
  readonly outcome: 'identified';
  readonly services: readonly Service[];
  readonly requests: readonly Request[];
}

type Submission = Refusal | { readonly outcome: 'identified'; readonly request: { readonly protocol: string } };

const blank = () => ({
  code: '', pin: '', sitting: null as Sitting | null, selected: null as Service | null,
  answers: {} as FormState, missing: [] as string[], protocol: '', message: '', busy: false,
  fallback: [] as readonly string[],
});
const state = reactive(blank());
const session = kioskSession(() => Object.assign(state, blank()));
const fetcher = useScreensFetch();
const { t, locale } = useI18n();
const key = 'huvela.services.kiosk';
const text = (value: LocalizedText) => localized(value, locale.value);

async function run<T extends Refusal | { outcome: 'identified' }>(path: string, fields: Record<string, unknown>): Promise<T | undefined> {
  if (state.busy) return;
  const current = session.capture();
  state.busy = true;
  state.message = '';
  state.fallback = [];
  const body = { ...fields, code: state.code, pin: state.pin };
  state.pin = '';
  try {
    const result = await fetcher(`/api/huvela/ui/services/kiosk/${path}`, { method: 'POST', body }) as T;
    if (!current()) return;
    if (result.outcome === 'refused') {
      session.finish();
      state.message = t((result as Refusal).i18nKey);
      state.fallback = (result as Refusal).fallback;
      session.touch();
      return;
    }
    return result;
  }
  catch (error) {
    if (!current()) return;
    const failure = describeFailure(error);
    state.message = t(failure.i18nKey, { ...failure.params });
  }
  finally {
    if (current()) state.busy = false;
  }
}

async function signIn() {
  const sitting = await run<Sitting | Refusal>('open', {});
  if (sitting?.outcome === 'identified') state.sitting = sitting;
}

function select(item: Service | null) {
  state.selected = item;
  state.answers = item ? formState(item.form) : {};
  state.missing = [];
  state.pin = '';
  state.message = '';
}

async function submit() {
  const item = state.selected;
  if (!item) return;
  state.missing = missingAnswers(item.form, state.answers);
  if (state.missing.length) return;
  const result = await run<Submission>('submit', { serviceKey: item.key, version: item.version, answers: answersOf(item.form, state.answers) });
  if (result?.outcome === 'identified') {
    session.finish();
    state.protocol = result.request.protocol;
    session.touch();
  }
}

function clearWhenHidden() {
  if (document.hidden) session.finish();
}

onMounted(() => {
  document.addEventListener('visibilitychange', clearWhenHidden);
  window.addEventListener('pagehide', session.finish);
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', clearWhenHidden);
  window.removeEventListener('pagehide', session.finish);
  session.finish();
});
</script>

<template>
  <div
    class="flex flex-col gap-6"
    @pointerdown="session.touch"
    @keydown="session.touch"
    @input="session.touch"
  >
    <UButton
      v-if="state.sitting || state.busy || state.protocol"
      class="min-h-16"
      block
      variant="outline"
      icon="i-lucide-log-out"
      :label="t(`${key}.finish`)"
      @click="session.finish"
    />
    <ImansFormError
      v-if="state.message"
      :message="state.message"
    />
    <ul v-if="state.fallback.length">
      <li
        v-for="option in state.fallback"
        :key="option"
      >
        {{ t(`huvela.devices.fallbacks.${option}`) }}
      </li>
    </ul>
    <UAlert
      v-if="state.protocol"
      role="status"
      :title="t(`${key}.submitted`, { protocol: state.protocol })"
    />
    <form
      v-else-if="!state.sitting || state.selected"
      class="flex flex-col gap-6"
      autocomplete="off"
      @submit.prevent="state.selected ? submit() : signIn()"
    >
      <UFormField
        v-if="!state.sitting"
        name="code"
        :label="t(`${key}.code`)"
      >
        <UInput
          v-model="state.code"
          class="w-full min-h-16"
          autocomplete="off"
          :maxlength="100"
          :disabled="state.busy"
        />
      </UFormField>
      <template v-if="state.selected">
        <ImansSectionHeader :title="text(state.selected.labels)" />
        <ServiceFormFields
          v-model="state.answers"
          :form="state.selected.form"
          :invalid="state.missing"
        />
      </template>
      <UFormField
        name="pin"
        :label="t(state.selected ? `${key}.repeat_pin` : `${key}.pin`)"
      >
        <UInput
          v-model="state.pin"
          class="w-full min-h-16"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          :maxlength="6"
          :disabled="state.busy"
        />
      </UFormField>
      <UButton
        class="min-h-16"
        block
        type="submit"
        :loading="state.busy"
        :disabled="!state.code.trim() || !/^\d{6}$/.test(state.pin)"
        :label="t(state.selected ? `${key}.submit` : `${key}.continue`)"
      />
      <UButton
        v-if="state.selected"
        class="min-h-16"
        block
        variant="outline"
        :disabled="state.busy"
        :label="t(`${key}.back`)"
        @click="select(null)"
      />
      <p v-else>
        {{ t(`${key}.alternative`) }}
      </p>
    </form>
    <template v-else>
      <ImansSectionHeader :title="t(`${key}.services`)" />
      <p v-if="!state.sitting.services.length">
        {{ t(`${key}.no_services`) }}
      </p>
      <ul class="flex flex-col gap-3">
        <li
          v-for="item in state.sitting.services"
          :key="item.key"
        >
          <UButton
            class="min-h-16 justify-start text-left"
            block
            variant="outline"
            @click="select(item)"
          >
            <span class="flex flex-col gap-1">
              <span>{{ text(item.labels) }}</span>
              <span v-if="text(item.summaries)">{{ text(item.summaries) }}</span>
            </span>
          </UButton>
        </li>
      </ul>
      <ImansSectionHeader :title="t(`${key}.requests`)" />
      <p v-if="!state.sitting.requests.length">
        {{ t(`${key}.no_requests`) }}
      </p>
      <ul class="flex flex-col gap-3">
        <li
          v-for="item in state.sitting.requests"
          :key="item.protocol"
          class="flex flex-col gap-2 rounded-md border border-default p-4"
        >
          <p class="font-medium">
            {{ text(item.labels) }}
          </p>
          <p>{{ t(`${key}.status`, { protocol: item.protocol, state: t(`huvela.services.requests.states.${item.state}`) }) }}</p>
          <p
            v-for="(reply, index) in item.replies"
            :key="index"
            class="whitespace-pre-wrap break-words"
          >
            {{ reply }}
          </p>
          <p v-if="item.collectLetter">
            {{ t(`${key}.collect_letter`) }}
          </p>
        </li>
      </ul>
    </template>
  </div>
</template>
