<script setup lang="ts">
/**
 * One field group as its reader sees it: its values in force, what the reader may do about it and
 * the request waiting on it. For the person: "Change" (direct), "Request a change" (decided by HR)
 * or "Only HR changes this"; a request waiting shows its state, and a returned one the decider's
 * comment with "Change and send again". For HR: "Edit". Large actions, one column on a phone.
 */
import { computed } from 'vue';
import { useCatalogOptions } from '../../../../kernel/catalog';
import { countryName } from '../persons';
import { labelsShown, linesOf } from './display';
import { type ChangeRequest, type FieldGroup, type FieldGroupView, type PersonalData, policyIcon, requestColor } from './types';

const props = defineProps<{
  group: FieldGroup;
  view: FieldGroupView;
  data: PersonalData;
  mode: 'self' | 'staff';
  /** HR may edit (staff mode). */
  canEdit?: boolean;
}>();
const emit = defineEmits<{ change: []; withdraw: [request: ChangeRequest]; resubmit: [request: ChangeRequest] }>();

const { t, locale } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.people.identity_personal_data';
const marital = useCatalogOptions('people.marital_status');
const education = useCatalogOptions('people.education_level');

const lines = computed(() => linesOf(props.group, props.data, {
  t: (key, params) => t(key, params ?? {}),
  date: value => format.date(value),
  country: code => countryName(code, locale.value),
  code: (kind, code) => (kind === 'marital_status' ? marital.options.value : education.options.value).find(option => option.value === code)?.label ?? code,
}));
const showLabels = computed(() => labelsShown(lines.value));
const pending = computed(() => props.view.pending);
const headingId = computed(() => `personal-data-${props.group}`);
const action = computed(() => {
  if (props.mode === 'staff') return props.canEdit ? { label: t(`${KEY}.actions.edit`), icon: 'i-lucide-pencil' } : null;
  if (pending.value) return null;
  if (props.view.policy === 'direct') return { label: t(`${KEY}.actions.change`), icon: policyIcon('direct') };
  if (props.view.policy === 'request') return { label: t(`${KEY}.actions.request`), icon: policyIcon('request') };
  return null;
});
</script>

<template>
  <article
    class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
    :aria-labelledby="headingId"
  >
    <header class="flex flex-col gap-1">
      <h3
        :id="headingId"
        class="font-heading text-base font-medium text-highlighted"
      >
        {{ t(`${KEY}.groups.${group}.title`) }}
      </h3>
      <p
        v-if="mode === 'self'"
        class="flex items-center gap-2 text-sm text-muted"
      >
        <UIcon
          :name="policyIcon(view.policy)"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ t(`${KEY}.policy_help.${view.policy}`) }}
      </p>
    </header>
    <p
      v-if="view.hidden"
      class="text-sm text-muted"
    >
      {{ t(`${KEY}.hidden`) }}
    </p>
    <dl
      v-else
      class="flex flex-col gap-2"
    >
      <div
        v-for="(line, index) in lines"
        :key="index"
        class="flex flex-col"
      >
        <dt :class="showLabels ? 'text-sm text-muted' : 'sr-only'">
          {{ line.label }}
        </dt>
        <dd class="break-words text-highlighted">
          {{ line.value }}
        </dd>
      </div>
    </dl>
    <div
      v-if="pending"
      class="flex flex-col gap-2 rounded-md border border-default bg-elevated/50 p-3"
      role="status"
    >
      <div class="flex flex-wrap items-center gap-2">
        <UBadge
          :label="t(`${KEY}.states.${pending.state}`)"
          :color="requestColor(pending.state)"
          variant="subtle"
        />
        <span class="text-sm text-muted">
          {{ t(`${KEY}.pending.sent`, { date: format.date((pending.submittedAt ?? pending.createdAt).slice(0, 10)) }) }}
        </span>
      </div>
      <p
        v-if="pending.state === 'submitted'"
        class="text-sm text-default"
      >
        {{ t(`${KEY}.pending.waiting`) }}
      </p>
      <p
        v-if="pending.state === 'returned' && pending.decisionComment"
        class="text-sm text-default"
      >
        <span class="font-medium">{{ t(`${KEY}.pending.returned_comment`) }}</span> {{ pending.decisionComment }}
      </p>
      <div
        v-if="mode === 'self'"
        class="flex flex-col gap-2 @md:flex-row"
      >
        <UButton
          v-if="pending.state === 'returned'"
          :label="t(`${KEY}.actions.resubmit`)"
          icon="i-lucide-send"
          color="primary"
          class="min-h-12 justify-center"
          @click="emit('resubmit', pending)"
        />
        <UButton
          :label="t(`${KEY}.actions.withdraw`)"
          icon="i-lucide-undo-2"
          color="neutral"
          variant="outline"
          class="min-h-12 justify-center"
          @click="emit('withdraw', pending)"
        />
      </div>
    </div>
    <UButton
      v-if="action"
      :label="action.label"
      :icon="action.icon"
      color="neutral"
      variant="outline"
      class="min-h-12 justify-center @md:self-start"
      @click="emit('change')"
    />
  </article>
</template>
