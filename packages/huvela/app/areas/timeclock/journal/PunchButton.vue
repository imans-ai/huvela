<script setup lang="ts">
/**
 * The punch, phone first: two taps. The first shows the server's clock and the zone the punch will
 * be recorded in (and, where the Establishment's policy asks for the position, the notice first);
 * the second records it. The answer shows exactly what was recorded and when, with the receipt. A
 * failure keeps the tap's key, so "Try again" can never record twice; a new tap gets a new key.
 * Nothing here ever blocks a punch: a refused position is simply not sent.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { newTapKey, serverNowMs, serverOffset, wallClock } from './clock';
import { usePunch } from './queries';
import ReceiptCard from './ReceiptCard.vue';
import type { MyTimeRelationship, PunchInput, PunchResult } from './types';

const props = defineProps<{
  relationship: MyTimeRelationship;
  /** The server's clock at the last read. */
  serverNow: string;
  /** Whether the session may punch. */
  canPunch: boolean;
}>();

const emit = defineEmits<{ recorded: [result: PunchResult] }>();

const { t, locale } = useI18n();
const punch = usePunch();

type Step = 'idle' | 'confirming' | 'recording' | 'recorded' | 'failed';
const step = ref<Step>('idle');
const result = ref<PunchResult | null>(null);
const tapKey = ref<string | null>(null);
const positionShared = ref<boolean | null>(null);

const offset = ref(serverOffset(props.serverNow, Date.now()));
const tick = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

watch(() => props.serverNow, (value) => {
  offset.value = serverOffset(value, Date.now());
});

onMounted(() => {
  timer = setInterval(() => {
    tick.value = Date.now();
  }, 1000);
});

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});

const clock = computed(() => wallClock(serverNowMs(offset.value, tick.value), props.relationship.timeZone, locale.value));
const collector = computed<'web' | 'mobile'>(() => (import.meta.client && window.matchMedia('(pointer: coarse)').matches ? 'mobile' : 'web'));

function start(): void {
  result.value = null;
  tapKey.value = newTapKey();
  positionShared.value = null;
  step.value = 'confirming';
}

function cancel(): void {
  step.value = 'idle';
  tapKey.value = null;
}

/** The position, when the policy asks and the device shares it within a few seconds; otherwise nothing. */
function readPosition(): Promise<PunchInput['position']> {
  if (!props.relationship.asksLocation || !import.meta.client || !('geolocation' in navigator)) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        positionShared.value = true;
        resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy ?? null });
      },
      () => {
        positionShared.value = false;
        resolve(null);
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 },
    );
  });
}

async function record(): Promise<void> {
  if (!tapKey.value) tapKey.value = newTapKey();
  step.value = 'recording';
  const position = await readPosition();
  const recorded = await punch.run({
    relationshipId: props.relationship.id,
    collector: collector.value,
    idempotencyKey: tapKey.value,
    position,
    deviceClock: new Date().toISOString(),
    deviceZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }, { idempotencyKey: tapKey.value });
  if (!recorded) {
    step.value = 'failed';
    return;
  }
  result.value = recorded;
  offset.value = serverOffset(recorded.serverNow, Date.now());
  step.value = 'recorded';
  tapKey.value = null;
  emit('recorded', recorded);
}
</script>

<template>
  <section
    class="flex flex-col gap-4 rounded-md border border-default bg-default p-4"
    :aria-label="t('huvela.timeclock.journal.punch.region')"
  >
    <div class="flex flex-col gap-1">
      <p class="text-sm text-muted">
        {{ t('huvela.timeclock.journal.punch.server_time') }}
      </p>
      <p
        class="font-heading text-4xl font-medium text-highlighted tabular-nums"
        aria-live="off"
      >
        {{ clock }}
      </p>
      <p class="text-sm text-muted">
        {{ t('huvela.timeclock.journal.punch.zone', { zone: relationship.timeZone }) }}
      </p>
    </div>

    <UAlert
      v-if="!canPunch"
      color="neutral"
      variant="subtle"
      icon="i-lucide-lock"
      :title="t('huvela.timeclock.journal.punch.not_allowed.title')"
      :description="t('huvela.timeclock.journal.punch.not_allowed.description')"
    />

    <template v-else-if="step === 'idle' || step === 'recorded'">
      <UButton
        :label="t('huvela.timeclock.journal.punch.button')"
        icon="i-lucide-fingerprint"
        color="primary"
        size="xl"
        block
        class="min-h-16 justify-center"
        @click="start"
      />
    </template>

    <div
      v-else-if="step === 'confirming' || step === 'recording'"
      class="flex flex-col gap-3"
    >
      <p class="font-heading text-base font-medium text-highlighted">
        {{ t('huvela.timeclock.journal.punch.confirm_title') }}
      </p>
      <UAlert
        v-if="relationship.asksLocation"
        color="neutral"
        variant="subtle"
        icon="i-lucide-map-pin"
        :title="t('huvela.timeclock.journal.punch.location_notice_title')"
        :description="relationship.locationNotice ?? t('huvela.timeclock.journal.punch.location_notice_default')"
      />
      <div class="flex flex-col gap-2 @3xl:flex-row">
        <UButton
          :label="step === 'recording' ? t('huvela.timeclock.journal.punch.recording') : t('huvela.timeclock.journal.punch.confirm')"
          icon="i-lucide-check"
          color="primary"
          size="xl"
          class="min-h-16 flex-1 justify-center"
          :loading="step === 'recording'"
          :disabled="step === 'recording'"
          @click="record"
        />
        <UButton
          :label="t('huvela.timeclock.journal.punch.cancel')"
          variant="outline"
          color="neutral"
          size="xl"
          class="min-h-16 justify-center"
          :disabled="step === 'recording'"
          @click="cancel"
        />
      </div>
    </div>

    <div
      v-else-if="step === 'failed'"
      class="flex flex-col gap-3"
    >
      <UAlert
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t('huvela.timeclock.journal.punch.failed')"
        :description="punch.message"
      />
      <div class="flex flex-col gap-2 @3xl:flex-row">
        <UButton
          :label="t('huvela.timeclock.journal.punch.retry')"
          icon="i-lucide-rotate-ccw"
          color="primary"
          size="xl"
          class="min-h-16 flex-1 justify-center"
          @click="record"
        />
        <UButton
          :label="t('huvela.timeclock.journal.punch.cancel')"
          variant="outline"
          color="neutral"
          size="xl"
          class="min-h-16 justify-center"
          @click="cancel"
        />
      </div>
    </div>

    <div
      v-if="step === 'recorded' && result"
      class="flex flex-col gap-3"
      role="status"
      aria-live="polite"
    >
      <UAlert
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        :title="result.replayed ? t('huvela.timeclock.journal.punch.replayed_title') : t('huvela.timeclock.journal.punch.recorded_title')"
        :description="t('huvela.timeclock.journal.punch.recorded_at', { time: result.receipt.localTime, zone: result.receipt.timeZone, sequence: result.receipt.sequence })"
      />
      <p
        v-if="positionShared === false"
        class="text-sm text-muted"
      >
        {{ t('huvela.timeclock.journal.punch.location_unavailable') }}
      </p>
      <UAlert
        v-for="alert in result.alerts"
        :key="alert.code"
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t(alert.messageKey, { ...alert.params })"
      />
      <ReceiptCard
        :receipt="result.receipt"
        emphasis
      />
    </div>
  </section>
</template>
