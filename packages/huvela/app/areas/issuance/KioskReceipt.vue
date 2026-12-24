<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { describeFailure, useScreensFetch } from '../../kernel/screens';
import StatementView from './StatementView.vue';
import { api, copy, type Line, type Sitting, type Statement } from './model';

interface KioskSitting extends Sitting {
  hash: string;
  locale?: string;
  items: (Statement & { request: Statement['request'] & { level: string } })[];
  canConfirm: boolean;
}

type Refusal = { outcome: 'refused'; i18nKey: string; fallback: string[] };
type Open = Refusal | { outcome: 'identified'; sittings: KioskSitting[] };
type Decision = Refusal | { outcome: 'confirmed'; confirmed: number; disputed: number };

const fetcher = useScreensFetch();
const { t, locale } = useI18n();
const key = `${copy}.kiosk`;
const blank = () => ({ code: '', pin: '', sittings: null as KioskSitting[] | null, selected: '', disputed: {} as Record<string, string>, receipt: null as Exclude<Decision, Refusal> | null, message: '', busy: false });
const state = reactive(blank());
const seconds = ref(0);
let generation = 0;
let deadline = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function clear() {
  generation++;
  deadline = 0;
  seconds.value = 0;
  Object.assign(state, blank());
}

function tick() {
  if (!deadline) return;
  seconds.value = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (seconds.value === 0) clear();
}

function touch() {
  tick();
  deadline = Date.now() + 60_000;
  seconds.value = 60;
}

function clearWhenHidden() {
  if (document.hidden) clear();
}

onMounted(() => {
  timer = setInterval(tick, 250);
  document.addEventListener('visibilitychange', clearWhenHidden);
  window.addEventListener('pagehide', clear);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', clearWhenHidden);
  window.removeEventListener('pagehide', clear);
  clear();
});

const sitting = computed(() => state.sittings?.find(item => item.id === state.selected));
const isPending = (line: Line) => line.state === 'awaiting' && line.acceptanceState === 'pending';
const disputes = computed(() => Object.entries(state.disputed).map(([lineId, account]) => ({ lineId, account })));
const canSubmit = computed(() => {
  if (!sitting.value || !disputes.value.every(({ account }) => account.trim())) return false;
  if (sitting.value.canConfirm) return true;
  const blocked = new Set(sitting.value.lines.filter(line => line.id in state.disputed || line.state === 'disputed').map(line => line.acceptanceId));
  return sitting.value.items.every(item => item.request.level === 'acknowledgement' || blocked.has(item.request.id));
});

function select(id: string) {
  state.selected = id;
  state.disputed = {};
  state.pin = '';
  state.message = '';
}

function toggle(line: Line, notReceived: boolean) {
  if (notReceived) state.disputed[line.id] = '';
  else {
    const { [line.id]: _removed, ...remaining } = state.disputed;
    state.disputed = remaining;
  }
}

async function run<T extends Open | Decision>(path: string, fields: Record<string, unknown>, done: (result: Exclude<T, Refusal>) => void) {
  if (state.busy || !/^\d{6}$/.test(state.pin) || !state.code.trim()) return;
  touch();
  const at = generation;
  state.busy = true;
  state.message = '';
  const body = { ...fields, code: state.code, pin: state.pin };
  state.pin = '';
  try {
    const result = await fetcher(`${api}/kiosk/${path}`, { method: 'POST', body }) as T;
    tick();
    if (at !== generation) return;
    if (result.outcome === 'refused') {
      clear();
      state.message = t(result.i18nKey);
      touch();
    }
    else done(result as Exclude<T, Refusal>);
  }
  catch (error) {
    tick();
    if (at !== generation) return;
    const failure = describeFailure(error);
    clear();
    state.message = t(failure.i18nKey, { ...failure.params });
    touch();
  }
  finally {
    if (at === generation) state.busy = false;
  }
}

async function open() {
  await run<Open>('open', { locale: locale.value }, (result) => {
    state.sittings = result.sittings;
    select(result.sittings[0]?.id ?? '');
  });
}

async function confirmReceipt() {
  const current = sitting.value;
  if (!current || !canSubmit.value) return;
  await run<Decision>('confirm', { issuanceId: current.id, hash: current.hash, locale: current.locale, confirmed: true, disputedLines: disputes.value }, (result) => {
    clear();
    state.receipt = result;
    touch();
  });
}
</script>

<template>
  <div
    class="flex flex-col gap-5"
    @keydown="touch"
    @pointerdown="touch"
    @input="touch"
  >
    <UAlert
      color="warning"
      :description="t(`${key}.evidence`)"
    />
    <div
      v-if="seconds"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <p>{{ t(`${key}.countdown`, { seconds }) }}</p>
      <UButton
        class="min-h-16"
        variant="outline"
        :label="t(`${key}.finish`)"
        @click="clear"
      />
    </div>
    <ImansFormError
      v-if="state.message"
      :message="state.message"
    />
    <UAlert
      v-if="state.receipt"
      role="status"
      color="success"
      :title="t(`${key}.receipt`)"
      :description="t(`${key}.result`, state.receipt)"
    />
    <form
      v-else-if="!state.sittings"
      class="flex flex-col gap-4"
      @submit.prevent="open"
    >
      <UFormField :label="t(`${key}.registration`)">
        <UInput
          v-model="state.code"
          class="w-full"
          size="xl"
          autocomplete="off"
          :maxlength="100"
          required
        />
      </UFormField>
      <UFormField :label="t(`${key}.pin`)">
        <UInput
          v-model="state.pin"
          class="w-full"
          size="xl"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          pattern="[0-9]{6}"
          :maxlength="6"
          required
        />
      </UFormField>
      <UButton
        type="submit"
        class="min-h-16"
        block
        :loading="state.busy"
        :label="t(`${key}.open`)"
      />
    </form>
    <p v-else-if="!state.sittings.length">
      {{ t(`${key}.empty`) }}
    </p>
    <template v-else-if="sitting">
      <div
        v-if="state.sittings.length > 1"
        class="flex flex-col gap-2"
      >
        <UButton
          v-for="(item, index) in state.sittings"
          :key="item.id"
          class="min-h-16"
          variant="outline"
          :aria-pressed="item.id === sitting.id"
          :disabled="state.busy"
          :label="t(`${key}.sitting`, { index: index + 1, place: item.place })"
          @click="select(item.id)"
        />
      </div>
      <form
        class="flex flex-col gap-4"
        @submit.prevent="confirmReceipt"
      >
        <UCard
          v-for="line in sitting.lines"
          :key="line.id"
        >
          <div class="flex flex-col gap-3">
            <p class="font-semibold">
              {{ line.quantity }} × {{ line.label }} <span v-if="line.size">· {{ line.size }}</span>
            </p>
            <p>{{ t(`${key}.line.${line.state}`) }}</p>
            <UCheckbox
              v-if="isPending(line)"
              class="min-h-16 items-center"
              :model-value="line.id in state.disputed"
              :label="t(`${key}.notReceived`)"
              @update:model-value="toggle(line, $event === true)"
            />
            <UFormField
              v-if="line.id in state.disputed"
              :label="t(`${key}.account`)"
            >
              <UTextarea
                v-model="state.disputed[line.id]"
                class="w-full"
                :maxlength="2000"
                required
              />
            </UFormField>
          </div>
        </UCard>
        <UCard
          v-for="item in sitting.items"
          :key="item.request.id"
        >
          <StatementView :item="item" />
        </UCard>
        <UAlert
          v-if="!sitting.canConfirm"
          color="warning"
          :description="t(`${key}.higherLevel`)"
        />
        <UFormField :label="t(`${key}.confirmPin`)">
          <UInput
            v-model="state.pin"
            class="w-full"
            size="xl"
            type="password"
            inputmode="numeric"
            autocomplete="off"
            pattern="[0-9]{6}"
            :maxlength="6"
            required
          />
        </UFormField>
        <UButton
          type="submit"
          class="min-h-16"
          block
          :loading="state.busy"
          :disabled="!canSubmit"
          :label="t(`${key}.confirm`)"
        />
      </form>
    </template>
  </div>
</template>
