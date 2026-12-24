<script setup lang="ts">
/**
 * Worker PINs, handled by HR in person: find a worker the viewer's Grant covers, see where their
 * PIN stands, hand over a one-time code (shown this once, to read out or write down) or reset a
 * forgotten PIN, which also lifts every lock. The worker then sets the PIN at a kiosk. HR never
 * sees or chooses a PIN.
 */
import { refDebounced } from '@vueuse/core';
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../screens';
import { usePinCommands, usePinSearch } from './queries';
import type { IssuedPinCode, PinStatusRow } from './types';

const { t, locale } = useI18n();
const confirm = useImansConfirm();
const toast = useToast();

const text = ref('');
const searched = refDebounced(text, 300);
const ready = computed(() => searched.value.trim().length >= 2);
const results = usePinSearch(searched);

const target = ref('');
const { issueCode, resetPin } = usePinCommands(() => target.value);
const issued = ref<{ name: string; code: IssuedPinCode } | null>(null);

const instant = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }));
const format = (at: string) => instant.value.format(new Date(at));

function stateLine(row: PinStatusRow): string {
  if (row.state === 'active' && row.pinSetAt) return t('huvela.devices.pins.states.active_since', { date: format(row.pinSetAt) });
  if (row.state === 'code_issued' && row.codeExpiresAt) return t('huvela.devices.pins.states.code_issued_until', { date: format(row.codeExpiresAt) });
  return t(`huvela.devices.pins.states.${row.state}`);
}

function dismiss() {
  issued.value = null;
}

async function handOver(row: PinStatusRow) {
  if (row.state === 'active') {
    const confirmed = await confirm({
      title: t('huvela.devices.pins.reset.title'),
      description: t('huvela.devices.pins.reset.description'),
      confirmLabel: t('huvela.devices.pins.reset.confirm'),
      destructive: true,
    });
    if (!confirmed) return;
  }
  target.value = row.personId;
  const reset = row.state === 'active';
  const answer = reset
    ? await resetPin.run({}, { expectedVersion: row.version })
    : await issueCode.run({}, { expectedVersion: row.version });
  if (!answer) {
    toast.add({ title: reset ? resetPin.message : issueCode.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  issued.value = { name: row.name ?? '—', code: answer };
  await results.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.devices.pins.title')"
      :description="t('huvela.devices.pins.description')"
    />
    <UAlert
      v-if="issued"
      color="info"
      variant="subtle"
      icon="i-lucide-key-round"
      :title="t('huvela.devices.pins.issued.title', { name: issued.name })"
      :actions="[{ label: t('huvela.devices.pins.issued.done'), color: 'neutral', variant: 'outline', onClick: dismiss }]"
    >
      <template #description>
        <span class="flex flex-col gap-2">
          <span class="font-mono text-2xl tracking-widest text-highlighted">{{ issued.code.code }}</span>
          <span>{{ t('huvela.devices.pins.issued.description', { date: format(issued.code.expiresAt) }) }}</span>
        </span>
      </template>
    </UAlert>
    <UInput
      v-model="text"
      class="w-full @3xl:max-w-md"
      icon="i-lucide-search"
      :placeholder="t('huvela.devices.pins.search')"
      :aria-label="t('huvela.devices.pins.search')"
    />
    <p
      v-if="!ready"
      class="text-sm text-muted"
    >
      {{ t('huvela.devices.pins.search_hint') }}
    </p>
    <HuvelaRegion
      v-else
      :query="results"
      :empty="{ icon: 'i-lucide-user-search', title: t('huvela.devices.pins.empty_title'), description: t('huvela.devices.pins.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.personId"
            class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col">
              <span class="font-medium text-highlighted">{{ row.name ?? '—' }}</span>
              <span class="text-sm text-muted">{{ stateLine(row) }}</span>
            </div>
            <UButton
              color="neutral"
              variant="outline"
              :icon="row.state === 'active' ? 'i-lucide-rotate-ccw' : 'i-lucide-key-round'"
              :loading="(issueCode.pending || resetPin.pending) && target === row.personId"
              :label="row.state === 'active' ? t('huvela.devices.pins.reset.action') : t('huvela.devices.pins.issue')"
              @click="handOver(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
