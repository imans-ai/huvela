<script setup lang="ts">
import { computed, reactive, ref, useId } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { useEstablishments } from '../../../kernel/structure';
import { type Appointment, type CalendarEntry, type Mode, type Slot, api, copy, dateOffset, showTime, utcInput } from './model';
import SlotPicker from './SlotPicker.vue';

const { t, locale } = useI18n();
const confirmed = ref({ from: dateOffset(), to: dateOffset(14) });
const calendar = useHuvelaQuery<CalendarEntry[]>(`${api}/calendar`, { query: confirmed, isEmpty: items => !items.length });
const establishments = useEstablishments();
const places = computed(() => (establishments.data ?? []).map(item => ({ value: item.id, label: item.attributes?.name ?? item.registrationFormatted })));
const action = ref<'availability' | 'blocks' | 'convene' | 'book' | 'reschedule' | 'cancel' | 'outcome'>('availability');
const row = ref<Appointment | null>(null);
const open = ref(false);
const selected = ref<Slot | null>(null);
const lookup = ref<{ typeKey: string; relationshipId: string } | null>(null);
const formId = useId();
const state = reactive({ desk: '', establishmentId: '', zone: 'America/Sao_Paulo', weekday: 1, start: '', end: '',
  validFrom: dateOffset(), validUntil: '', typeKey: '', relationshipId: '', mode: 'phone' as Mode, reason: '', outcome: 'completed' as 'completed' | 'no_show' });
const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${api}/${action.value}`);
const settings = useHuvelaCommand<Record<string, unknown>, unknown>('PUT', () => `${api}/${action.value}`);
const message = ref('');
const attempt = ref('');

function edit(kind: typeof action.value, detail: Appointment | null = null) {
  action.value = kind;
  row.value = detail;
  selected.value = null;
  lookup.value = null;
  state.start = '';
  state.end = '';
  state.reason = '';
  message.value = '';
  attempt.value = crypto.randomUUID();
  open.value = true;
}

async function save() {
  const item = row.value;
  let body: Record<string, unknown>;
  if (action.value === 'availability') body = { desk: state.desk, establishmentId: state.establishmentId, weekday: state.weekday,
    start: state.start, end: state.end, zone: state.zone, validFrom: state.validFrom, validUntil: state.validUntil || null };
  else if (action.value === 'blocks') body = { desk: state.desk, start: utcInput(state.start), end: utcInput(state.end) };
  else if (action.value === 'convene' || action.value === 'book') {
    if (!lookup.value || !selected.value) {
      message.value = t(`${copy}.choose_slot`);
      return;
    }
    body = { ...lookup.value, start: selected.value.start, agentId: selected.value.agentId ?? undefined, mode: state.mode, opener: 'agent', reason: state.reason.trim() || undefined };
  }
  else if (!item) return;
  else if (action.value === 'reschedule') body = { id: item.id, start: utcInput(state.start) };
  else if (action.value === 'cancel') body = { id: item.id, reason: state.reason.trim() || undefined };
  else body = { id: item.id, state: state.outcome, note: state.reason.trim() || undefined };
  const writer = ['availability', 'blocks'].includes(action.value) ? settings : command;
  const saved = await writer.run(body, item ? { expectedVersion: item.version } : { idempotencyKey: attempt.value });
  if (!saved) {
    message.value = writer.message ?? '';
    return;
  }
  open.value = false;
  await calendar.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap items-end gap-2">
      <UFormField :label="t(`${copy}.from`)">
        <UInput
          v-model="confirmed.from"
          type="date"
        />
      </UFormField>
      <UFormField :label="t(`${copy}.to`)">
        <UInput
          v-model="confirmed.to"
          type="date"
        />
      </UFormField>
      <UButton
        variant="outline"
        :label="t(`${copy}.availability`)"
        @click="edit('availability')"
      />
      <UButton
        variant="outline"
        :label="t(`${copy}.blocks`)"
        @click="edit('blocks')"
      />
      <UButton
        variant="outline"
        :label="t(`${copy}.book`)"
        @click="edit('book')"
      />
      <UButton
        :label="t(`${copy}.convene`)"
        @click="edit('convene')"
      />
    </div>
    <HuvelaRegion
      :query="calendar"
      :empty="{ title: t(`${copy}.no_appointments`), icon: 'i-lucide-calendar' }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="(entry, index) in data"
            :key="`${entry.start}:${index}`"
            class="space-y-2 py-4"
          >
            <p class="font-semibold">
              {{ entry.detail?.label ?? t(`${copy}.${entry.detail ? 'neutral' : 'busy'}`) }}
            </p>
            <p>{{ showTime(entry.start, locale, entry.detail?.zone) }} – {{ showTime(entry.end, locale, entry.detail?.zone) }}</p>
            <p v-if="entry.name">
              {{ entry.name }}
            </p>
            <UBadge
              v-if="entry.detail"
              variant="subtle"
            >
              {{ t(`${copy}.states.${entry.detail.state}`) }}
            </UBadge>
            <p v-if="entry.agentAway">
              {{ t(`${copy}.away`) }}
            </p>
            <p v-if="entry.detail?.rescheduleRequested">
              {{ t(`${copy}.reschedule_pending`) }}
            </p>
            <div
              v-if="entry.detail?.state === 'booked'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                variant="outline"
                :label="t(`${copy}.reschedule`)"
                @click="edit('reschedule', entry.detail)"
              />
              <UButton
                variant="outline"
                :label="t(`${copy}.outcome`)"
                @click="edit('outcome', entry.detail)"
              />
              <UButton
                variant="ghost"
                :label="t(`${copy}.cancel`)"
                @click="edit('cancel', entry.detail)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :form-id="formId"
      :title="t(`${copy}.${action === 'cancel' ? 'cancel' : action}`)"
      :submit-label="t(`${copy}.confirm`)"
      :loading="settings.pending || command.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="save"
      >
        <ImansFormError
          v-if="message"
          :message="message"
        />
        <UFormField
          v-if="action === 'availability' || action === 'blocks'"
          :label="t(`${copy}.desk`)"
        >
          <UInput
            v-model="state.desk"
            required
          />
        </UFormField>
        <template v-if="action === 'availability'">
          <UFormField :label="t(`${copy}.establishment`)">
            <USelect
              v-model="state.establishmentId"
              :items="places"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.weekday`)">
            <UInput
              v-model.number="state.weekday"
              type="number"
              min="1"
              max="7"
              required
            />
          </UFormField>
          <UFormField :label="t(`${copy}.zone`)">
            <UInput
              v-model="state.zone"
              required
            />
          </UFormField>
          <UFormField :label="t(`${copy}.from`)">
            <UInput
              v-model="state.validFrom"
              type="date"
              required
            />
          </UFormField>
          <UFormField :label="t(`${copy}.to`)">
            <UInput
              v-model="state.validUntil"
              type="date"
            />
          </UFormField>
        </template>
        <UFormField
          v-if="action === 'availability' || action === 'blocks' || action === 'reschedule'"
          :label="t(`${copy}.${action === 'availability' ? 'start' : 'start_utc'}`)"
        >
          <UInput
            v-model="state.start"
            :type="action === 'availability' ? 'time' : 'datetime-local'"
            required
          />
        </UFormField>
        <UFormField
          v-if="action === 'availability' || action === 'blocks'"
          :label="t(`${copy}.${action === 'availability' ? 'end' : 'end_utc'}`)"
        >
          <UInput
            v-model="state.end"
            :type="action === 'availability' ? 'time' : 'datetime-local'"
            required
          />
        </UFormField>
        <template v-if="action === 'convene' || action === 'book'">
          <UFormField :label="t(`${copy}.key`)">
            <UInput
              v-model="state.typeKey"
              required
              @update:model-value="lookup = null; selected = null"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.relationship`)">
            <UInput
              v-model="state.relationshipId"
              required
              @update:model-value="lookup = null; selected = null"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.mode`)">
            <USelect
              v-model="state.mode"
              :items="(['phone', 'in_person', 'video'] as const).map((value) => ({ value, label: t(`${copy}.modes.${value}`) }))"
            />
          </UFormField>
          <UButton
            type="button"
            variant="outline"
            :label="t(`${copy}.find_slots`)"
            @click="lookup = { typeKey: state.typeKey, relationshipId: state.relationshipId }; selected = null"
          />
          <SlotPicker
            v-if="lookup"
            v-model="selected"
            v-bind="lookup"
            opener="agent"
          />
        </template>
        <UFormField
          v-if="action === 'outcome'"
          :label="t(`${copy}.outcome`)"
        >
          <USelect
            v-model="state.outcome"
            :items="(['completed', 'no_show'] as const).map((value) => ({ value, label: t(`${copy}.states.${value}`) }))"
          />
        </UFormField>
        <UFormField
          v-if="['book', 'convene', 'cancel', 'outcome'].includes(action)"
          :label="t(`${copy}.${action === 'outcome' ? 'note' : 'reason'}`)"
        >
          <UTextarea
            v-model="state.reason"
            :maxlength="action === 'outcome' ? 1000 : 300"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </div>
</template>
