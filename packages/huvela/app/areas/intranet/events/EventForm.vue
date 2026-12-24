<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { AudiencePicker, definitionOf, emptyDraft } from '../../../kernel/audience';
import { useHuvelaCommand } from '../../../kernel/screens';
import { type CalendarView, type EventDetail, endpoint } from './model';

const props = defineProps<{ spaces?: CalendarView['publishSpaces']; detail?: EventDetail; postpone?: boolean; canInviteAudience?: boolean }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ saved: [id: string] }>();
const { t } = useI18n();
const key = 'huvela.intranet.events.';
const schema = z.object({
  spaceId: z.string(), title: z.string(), body: z.string(), zone: z.string().min(1), allDay: z.boolean(),
  start: z.string(), end: z.string(), from: z.string(), to: z.string(), place: z.string(), link: z.string(),
  rsvp: z.enum(['none', 'open', 'invite']), capacity: z.string(), photographyNotice: z.string(), offHours: z.boolean(),
  frequency: z.enum(['once', 'daily', 'weekly', 'monthly']), until: z.string(), scope: z.enum(['one', 'following', 'future']),
});
function state(): z.infer<typeof schema> {
  const row = props.detail;
  return {
    spaceId: props.spaces?.[0]?.id ?? '', title: row?.title ?? '', body: row?.bodyHtml ?? '', zone: row?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    allDay: row?.allDay ?? false, start: row?.startsLocal ?? '', end: row?.endsLocal ?? '', from: row?.from ?? '', to: row?.to ?? '',
    place: row?.place ?? '', link: row?.link ?? '', rsvp: row?.rsvp ?? 'none', capacity: row?.capacity?.toString() ?? '',
    photographyNotice: row?.photographyNotice ?? '', offHours: row?.offHours ?? false, frequency: 'once', until: '', scope: 'one',
  };
}
const form = useImansForm(schema, state());
const audience = ref(emptyDraft());
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => props.postpone ? `${endpoint}/${props.detail?.id}/postpone` : endpoint);
let attempt = '';
watch(open, (opened) => {
  if (opened) {
    form.reset(state());
    audience.value = emptyDraft();
    attempt = globalThis.crypto.randomUUID();
  }
});
const spaces = computed(() => props.spaces?.map(({ id, name, company }) => ({ value: id, label: company ? t(`${key}company`) : name })) ?? []);
const options = (group: string, values: readonly string[]) => values.map(value => ({ value, label: t(`${key}${group}.${value}`) }));

async function submit() {
  const s = form.state;
  const timing = s.allDay ? { zone: s.zone, from: s.from, to: s.to } : { zone: s.zone, startsLocal: s.start, endsLocal: s.end };
  const row = props.detail;
  const saved = await command.run(props.postpone
    ? { timing }
    : {
        ...(row ? { id: row.id, scope: s.scope } : { spaceId: s.spaceId }),
        title: s.title, bodyHtml: s.body, locale: row?.locale ?? 'pt-br', timing, place: s.place, link: s.link,
        rsvp: s.rsvp, capacity: s.capacity === '' ? null : Number(s.capacity), photographyNotice: s.photographyNotice, offHours: s.offHours, reminderDays: row?.reminderDays ?? 1,
        ...(!row && s.rsvp === 'invite' ? { inviteAudience: definitionOf(audience.value) } : {}),
        ...(!row && s.frequency !== 'once' ? { series: { frequency: s.frequency, until: s.until } } : {}),
      }, row ? { expectedVersion: row.version } : { idempotencyKey: attempt });
  if (!saved) return;
  form.markSaved();
  open.value = false;
  emit('saved', saved.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}${postpone ? 'postpone' : detail ? 'edit' : 'create'}`)"
    :form-id="form.id"
    :submit-label="t(`${key}save`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <UForm
      :id="form.id"
      :schema="schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <ImansFormError
        v-if="command.message"
        :message="command.message"
      />
      <template v-if="!postpone">
        <UFormField
          v-if="!detail"
          :label="t(`${key}space`)"
          name="spaceId"
          required
        >
          <USelect
            v-model="form.state.spaceId"
            :items="spaces"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}title`)"
          name="title"
          required
        >
          <UInput
            v-model="form.state.title"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}description`)"
          name="body"
          required
        >
          <ImansRichText
            v-model="form.state.body"
            :max-length="20000"
          />
        </UFormField>
      </template>
      <UFormField
        :label="t(`${key}zone`)"
        name="zone"
        required
      >
        <UInput
          v-model="form.state.zone"
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-model="form.state.allDay"
        :label="t(`${key}all_day`)"
      />
      <template v-if="form.state.allDay">
        <UFormField
          :label="t(`${key}start`)"
          name="from"
          required
        >
          <UInput
            v-model="form.state.from"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}end_exclusive`)"
          name="to"
          required
        >
          <UInput
            v-model="form.state.to"
            type="date"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-else>
        <UFormField
          :label="t(`${key}start`)"
          name="start"
          required
        >
          <UInput
            v-model="form.state.start"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}end`)"
          name="end"
          required
        >
          <UInput
            v-model="form.state.end"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-if="!postpone">
        <UFormField
          :label="t(`${key}place`)"
          name="place"
        >
          <UInput
            v-model="form.state.place"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}link`)"
          name="link"
        >
          <UInput
            v-model="form.state.link"
            type="url"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="!detail"
          :label="t(`${key}rsvp_label`)"
          name="rsvp"
        >
          <USelect
            v-model="form.state.rsvp"
            :items="options('rsvp', canInviteAudience ? ['none', 'open', 'invite'] : ['none', 'open'])"
            class="w-full"
          />
        </UFormField>
        <AudiencePicker
          v-if="!detail && form.state.rsvp === 'invite'"
          v-model="audience"
        />
        <UFormField
          v-if="form.state.rsvp !== 'none'"
          :label="t(`${key}capacity`)"
          name="capacity"
        >
          <UInput
            v-model="form.state.capacity"
            inputmode="numeric"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${key}photography`)"
          name="photographyNotice"
        >
          <UInput
            v-model="form.state.photographyNotice"
            class="w-full"
          />
        </UFormField>
        <UCheckbox
          v-model="form.state.offHours"
          :label="t(`${key}off_hours`)"
        />
        <UFormField
          v-if="!detail"
          :label="t(`${key}repeat`)"
          name="frequency"
        >
          <USelect
            v-model="form.state.frequency"
            :items="options('frequency', ['once', 'daily', 'weekly', 'monthly'])"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="!detail && form.state.frequency !== 'once'"
          :label="t(`${key}until`)"
          name="until"
          required
        >
          <UInput
            v-model="form.state.until"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="detail?.series"
          :label="t(`${key}scope_label`)"
          name="scope"
        >
          <USelect
            v-model="form.state.scope"
            :items="options('scope', ['one', 'following', 'future'])"
            class="w-full"
          />
        </UFormField>
      </template>
    </UForm>
  </ImansFormSlideover>
</template>
