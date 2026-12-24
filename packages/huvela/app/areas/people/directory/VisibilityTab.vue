<script setup lang="ts">
/**
 * The Visibility tab of the Person Record, for holders of `huvela.visibility.restrict` (HR, the
 * privacy officer): whether the Person is hidden from the Directory today, every restriction with
 * its period, reason and state, and the actions to set one or lift the one in force. While a
 * restriction is in force the Person is left out of directory, search, typeahead, birthdays and
 * exports, and is a placeholder in the org chart.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import RestrictionForm from './RestrictionForm.vue';
import { useVisibilityRestrictions } from './queries';
import type { RestrictionView } from './types';

interface RecordProp {
  readonly person: { readonly id: string; readonly displayName: string };
}

const props = defineProps<{ record: RecordProp }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const restrictions = useVisibilityRestrictions(() => props.record.person.id);
const formOpen = ref(false);
const mode = ref<'set' | 'lift'>('set');
const target = ref<RestrictionView | null>(null);

const items = computed(() => restrictions.data?.items ?? []);
const today = computed(() => restrictions.data?.on ?? '');
/** The restriction in force or scheduled: only one at a time. */
const current = computed(() => items.value.find(item => item.state === 'in_force' || item.state === 'scheduled') ?? null);
const stateColor = (state: RestrictionView['state']) => (state === 'in_force' ? 'warning' : state === 'scheduled' ? 'info' : 'neutral');
const period = (item: RestrictionView) => {
  const from = format.date(item.validFrom, { dateStyle: 'medium' });
  if (item.liftedOn) return t('huvela.people.directory.restriction.period_lifted', { from, on: format.date(item.liftedOn, { dateStyle: 'medium' }) });
  if (item.validTo) return t('huvela.people.directory.restriction.period_until', { from, to: format.date(item.validTo, { dateStyle: 'medium' }) });
  return t('huvela.people.directory.restriction.period_open', { from });
};

function openSet() {
  mode.value = 'set';
  target.value = null;
  formOpen.value = true;
}

function openLift(item: RestrictionView) {
  mode.value = 'lift';
  target.value = item;
  formOpen.value = true;
}

async function onSaved() {
  await restrictions.refresh();
  emit('changed');
}

const empty = computed(() => ({
  icon: 'i-lucide-eye',
  title: t('huvela.people.directory.restriction.empty.title'),
  description: t('huvela.people.directory.restriction.empty.description'),
  actionLabel: t('huvela.people.directory.restriction.set_action'),
}));
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.directory.restriction.title')"
      :description="t('huvela.people.directory.restriction.description')"
    >
      <template
        v-if="items.length > 0 && !current"
        #actions
      >
        <UButton
          :label="t('huvela.people.directory.restriction.set_action')"
          icon="i-lucide-eye-off"
          color="neutral"
          variant="outline"
          @click="openSet"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="restrictions"
      :empty="empty"
      @empty-action="openSet"
    >
      <template #default>
        <ul class="flex flex-col gap-3">
          <li
            v-for="item in items"
            :key="item.id"
            class="flex flex-col gap-2 rounded-md border border-default p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="t(`huvela.people.directory.restriction.states.${item.state}`)"
                  :color="stateColor(item.state)"
                  variant="subtle"
                />
                <span class="text-sm text-default">{{ period(item) }}</span>
              </div>
              <UButton
                v-if="item.state === 'in_force' || item.state === 'scheduled'"
                :label="t('huvela.people.directory.restriction.lift_action')"
                icon="i-lucide-eye"
                color="neutral"
                variant="outline"
                @click="openLift(item)"
              />
            </div>
            <dl class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
              <div class="flex flex-col gap-0.5">
                <dt class="text-sm text-muted">
                  {{ t('huvela.people.directory.restriction.reason') }}
                </dt>
                <dd class="whitespace-pre-line text-default">
                  {{ item.reason ?? t('huvela.people.directory.restriction.reason_hidden') }}
                </dd>
              </div>
              <div
                v-if="item.liftReason"
                class="flex flex-col gap-0.5"
              >
                <dt class="text-sm text-muted">
                  {{ t('huvela.people.directory.restriction.lift_reason') }}
                </dt>
                <dd class="whitespace-pre-line text-default">
                  {{ item.liftReason }}
                </dd>
              </div>
            </dl>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <RestrictionForm
      v-model:open="formOpen"
      :person-id="record.person.id"
      :mode="mode"
      :restriction="target"
      :today="today"
      @saved="onSaved"
    />
  </section>
</template>
