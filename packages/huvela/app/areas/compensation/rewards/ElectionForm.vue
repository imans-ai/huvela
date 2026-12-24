<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

interface Details { state: string; defaulted?: boolean; reason?: string; lines: { code: string; price: string }[] }
interface Election { id: string; details: Details; closesAt: string }
interface Window {
  electionId: string;
  name: string;
  closesAt: string;
  unit: string;
  details: Details;
  version: number;
  options: { code: string; name: string | null; price: string; wallet: string; eligible: boolean; locked: boolean; reason: string | null }[];
}

const route = '/api/huvela/ui/compensation/me/choices';
const key = 'huvela.compensation.rewards';
const { t } = useI18n();
const time = useTimeFormat();
const query = useHuvelaQuery<{ windows: Window[]; elections: Election[]; relationships: { id: string; name: string }[] }>(route);
const command = useHuvelaCommand<Record<string, unknown>, object>('POST', route);
const selections = ref<Record<string, string[]>>({});
const now = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  now.value = Date.now();
  timer = setInterval(() => {
    now.value = Date.now();
  }, 30000);
});
onUnmounted(() => clearInterval(timer));
const life = reactive({ relationshipId: '', kind: 'partnership', occurredOn: '', evidenceId: '' });
const kinds = ['partnership', 'birth_or_adoption', 'loss_of_dependant', 'relocation', 'hours_or_regime', 'grade_change'];

const editable = (window: Window) => ['invited', 'draft'].includes(window.details.state) && now.value < Date.parse(window.closesAt);
const codes = (window: Window) => selections.value[window.electionId] ?? window.details.lines.map(line => line.code);
function toggle(window: Window, code: string, selected: boolean) {
  const set = new Set(codes(window));
  if (selected) set.add(code);
  else set.delete(code);
  selections.value[window.electionId] = [...set];
}
async function act(input: Record<string, unknown>) {
  if (!await command.run(input)) return;
  selections.value = {};
  await query.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader :title="t(`${key}.choices`)" />
    <ImansFormError
      v-if="command.message"
      :message="command.message"
    />
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <p v-if="!data.windows.length">
          {{ t(`${key}.no_windows`) }}
        </p>
        <section
          v-for="window in data.windows"
          :key="window.electionId"
          class="flex flex-col gap-3"
        >
          <h3 class="font-semibold">
            {{ window.name }}
          </h3>
          <p>{{ t(`${key}.deadline`, { date: time.instant(window.closesAt) }) }}</p>
          <p v-if="now && editable(window)">
            {{ t(`${key}.minutes_left`, Math.max(0, Math.ceil((Date.parse(window.closesAt) - now) / 60000))) }}
          </p>
          <p>{{ t(`${key}.allocation_note`) }}</p>
          <UBadge
            class="self-start"
            variant="soft"
          >
            {{ t(`${key}.states.${window.details.state}`) }}
          </UBadge>
          <UCard
            v-for="option in window.options"
            :key="option.code"
          >
            <UCheckbox
              class="min-h-16"
              :label="option.name ?? t(`${key}.unavailable_option`)"
              :description="`${option.price} ${window.unit === 'points' ? t(`${key}.points`) : window.unit} · ${t(`${key}.eligibility.${option.reason ?? 'eligible'}`)}`"
              :model-value="codes(window).includes(option.code) || (option.locked && editable(window))"
              :disabled="option.locked || !option.eligible || !editable(window)"
              @update:model-value="toggle(window, option.code, $event === true)"
            />
            <p
              v-if="option.locked"
              class="text-sm text-muted"
            >
              {{ t(`${key}.required`) }}
            </p>
          </UCard>
          <div
            v-if="editable(window)"
            class="flex flex-wrap gap-2"
          >
            <UButton
              class="min-h-16"
              :label="t(`${key}.save`)"
              :loading="command.pending"
              @click="act({ action: 'save', electionId: window.electionId, version: window.version, codes: codes(window) })"
            />
            <UButton
              class="min-h-16"
              :label="t(`${key}.submit`)"
              :loading="command.pending"
              :disabled="window.details.state !== 'draft' || !!selections[window.electionId]"
              @click="act({ action: 'submit', electionId: window.electionId, version: window.version })"
            />
          </div>
        </section>
        <ul class="divide-y divide-default">
          <li
            v-for="election in data.elections"
            :key="election.id"
            class="min-h-16 py-3"
          >
            {{ time.instant(election.closesAt) }} · {{ t(`${key}.states.${election.details.state}`) }}
            <span v-if="election.details.defaulted"> · {{ t(`${key}.defaulted`) }}</span>
            <p
              v-if="election.details.reason"
              class="text-sm text-muted"
            >
              {{ t(`${key}.result.${election.details.reason.split('.').at(-1)}`, t(`${key}.unavailable_option`)) }}
            </p>
          </li>
        </ul>
        <UForm
          v-if="data.relationships.length"
          :state="life"
          class="flex flex-col gap-3"
          @submit="act({ action: 'declare', ...life })"
        >
          <ImansSectionHeader :title="t(`${key}.declare`)" />
          <UFormField :label="t(`${key}.relationship`)">
            <USelect
              v-model="life.relationshipId"
              :items="data.relationships.map((row) => ({ value: row.id, label: row.name }))"
            />
          </UFormField>
          <UFormField :label="t(`${key}.life_events`)">
            <USelect
              v-model="life.kind"
              :items="kinds.map((kind) => ({ value: kind, label: t(`${key}.kinds.${kind}`) }))"
            />
          </UFormField>
          <UFormField :label="t(`${key}.occurred_on`)">
            <UInput
              v-model="life.occurredOn"
              type="date"
              required
            />
          </UFormField>
          <UFormField :label="t(`${key}.evidence`)">
            <UInput
              v-model="life.evidenceId"
              required
            />
          </UFormField>
          <UButton
            class="min-h-16 self-start"
            type="submit"
            :label="t(`${key}.declare`)"
            :loading="command.pending"
          />
        </UForm>
      </template>
    </HuvelaRegion>
  </section>
</template>
