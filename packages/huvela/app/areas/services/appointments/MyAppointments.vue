<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { type Appointment, type Mode, type Offer, type Slot, api, copy, showTime, utcInput } from './model';
import SlotPicker from './SlotPicker.vue';

const { t, locale } = useI18n();
const confirm = useImansConfirm();
const toast = useToast();
const mine = useHuvelaQuery<Appointment[]>(`${api}/mine`, { isEmpty: rows => !rows.length });
const offered = useHuvelaQuery<Offer[]>(`${api}/offer`, { isEmpty: rows => !rows.length });
const booking = useHuvelaCommand<{ typeKey: string; relationshipId: string; mode: Mode; start: string; agentId?: string; reason?: string }, Appointment>('POST', `${api}/book`);
const reschedule = useHuvelaCommand<{ id: string; start: string; agentId?: string }, Appointment>('POST', `${api}/reschedule`);
const cancel = useHuvelaCommand<{ id: string }, Appointment>('POST', `${api}/cancel`);
const formId = useId();
const open = ref(false);
const offer = ref<Offer | null>(null);
const appointment = ref<Appointment | null>(null);
const selected = ref<Slot | null>(null);
const mode = ref<Mode>('phone');
const reason = ref('');
const proposed = ref('');
const failure = ref('');
const attempt = ref('');
const picker = computed(() => offer.value
  ? { typeKey: offer.value.key, relationshipId: offer.value.relationshipId }
  : appointment.value?.typeKey && !appointment.value.companyInitiated ? { typeKey: appointment.value.typeKey, relationshipId: appointment.value.relationshipId } : null);

function edit(type: Offer | null, row: Appointment | null) {
  offer.value = type;
  appointment.value = row;
  mode.value = type?.modes[0] ?? row?.mode ?? 'phone';
  selected.value = null;
  proposed.value = '';
  reason.value = '';
  failure.value = '';
  attempt.value = crypto.randomUUID();
  open.value = true;
}

async function submit() {
  const slot = selected.value;
  const row = appointment.value;
  const type = offer.value;
  if (row && (slot || (!picker.value && proposed.value))) {
    const saved = await reschedule.run({ id: row.id, start: slot?.start ?? utcInput(proposed.value), agentId: slot?.agentId ?? undefined }, { expectedVersion: row.version });
    if (!saved) {
      failure.value = reschedule.message ?? '';
      return;
    }
  }
  else if (type && slot) {
    const saved = await booking.run({ typeKey: type.key, relationshipId: type.relationshipId, mode: mode.value, start: slot.start, agentId: slot.agentId ?? undefined,
      reason: reason.value.trim() || undefined }, { idempotencyKey: attempt.value });
    if (!saved) {
      failure.value = booking.message ?? '';
      return;
    }
  }
  else {
    failure.value = t(`${copy}.choose_slot`);
    return;
  }
  open.value = false;
  await mine.refresh();
}

async function cancelRow(row: Appointment) {
  if (!await confirm({ title: t(`${copy}.cancel`), description: t(`${copy}.cancel_confirm`), destructive: true })) return;
  if (!await cancel.run({ id: row.id }, { expectedVersion: row.version })) toast.add({ title: cancel.message ?? '', color: 'error' });
  else await mine.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <HuvelaRegion
      :query="mine"
      :empty="{ title: t(`${copy}.no_appointments`), icon: 'i-lucide-calendar' }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="min-h-16 space-y-2 py-4"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-semibold">{{ row.label ?? t(`${copy}.neutral`) }}</span>
              <UBadge variant="subtle">
                {{ t(`${copy}.states.${row.state}`) }}
              </UBadge>
            </div>
            <p>{{ showTime(row.start, locale, row.zone) }} · {{ t(`${copy}.modes.${row.mode}`) }}</p>
            <p v-if="row.place">
              {{ row.place }}
            </p>
            <p v-if="row.cancellationReason">
              {{ row.cancellationReason }}
            </p>
            <p v-if="row.rescheduleRequested">
              {{ t(`${copy}.reschedule_pending`) }}
            </p>
            <div
              v-if="row.state === 'booked'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="row.videoLink"
                class="min-h-16"
                :to="row.videoLink"
                target="_blank"
                :label="t(`${copy}.join`)"
              />
              <UButton
                class="min-h-16"
                variant="ghost"
                :to="`${api}/${row.id}/calendar`"
                external
                :label="t(`${copy}.download`)"
              />
              <UButton
                class="min-h-16"
                variant="outline"
                :label="t(`${copy}.${row.companyInitiated ? 'request_move' : 'reschedule'}`)"
                @click="edit(null, row)"
              />
              <UButton
                v-if="!row.companyInitiated"
                class="min-h-16"
                variant="ghost"
                :label="t(`${copy}.cancel`)"
                @click="cancelRow(row)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <h2 class="font-semibold">
      {{ t(`${copy}.book`) }}
    </h2>
    <HuvelaRegion
      :query="offered"
      :empty="{ title: t(`${copy}.no_types`), icon: 'i-lucide-calendar-x' }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="type in data"
            :key="`${type.key}:${type.relationshipId}`"
          >
            <UButton
              class="min-h-16 w-full"
              variant="outline"
              icon="i-lucide-calendar-plus"
              :label="type.label"
              @click="edit(type, null)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :form-id="formId"
      :title="t(`${copy}.${offer ? 'book' : 'reschedule'}`)"
      :submit-label="t(`${copy}.confirm`)"
      :loading="booking.pending || reschedule.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="failure"
          :message="failure"
        />
        <SlotPicker
          v-if="open && picker"
          :key="`${picker.typeKey}:${picker.relationshipId}`"
          v-model="selected"
          v-bind="picker"
        />
        <UFormField
          v-else
          :label="t(`${copy}.start_utc`)"
          required
        >
          <UInput
            v-model="proposed"
            type="datetime-local"
            required
          />
        </UFormField>
        <UFormField
          v-if="offer"
          :label="t(`${copy}.mode`)"
        >
          <USelect
            v-model="mode"
            :items="offer.modes.map((value) => ({ value, label: t(`${copy}.modes.${value}`) }))"
          />
        </UFormField>
        <UFormField
          v-if="offer && offer.reason !== 'none'"
          :label="t(`${copy}.reason`)"
          :required="offer.reason === 'required'"
        >
          <UTextarea
            v-model="reason"
            maxlength="300"
            :required="offer.reason === 'required'"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </div>
</template>
