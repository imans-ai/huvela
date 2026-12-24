<script setup lang="ts">
/**
 * The actions of an Action Plan: what, who and by when, each with its state (overdue is computed by
 * the server when read; a rescheduled action shows the date it had first). The owner of an action
 * completes it here or from their Task in the Inbox; whoever manages the plan also reschedules or
 * drops an open one, through the row's menu. Rows, not a table: an action owner reads this on a
 * phone, so each row is at least `min-h-16` and its actions keep their default size.
 */
import { ref } from 'vue';
import { useTimeFormat } from '../time';
import ActionChangeForm from './ActionChangeForm.vue';
import { useActionCommands } from './queries';
import { type ActionView, type PlanView, actionBadge } from './types';

defineProps<{ plan: PlanView }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();

const target = ref<ActionView | null>(null);
const changeMode = ref<'reschedule' | 'drop'>('reschedule');
const changeOpen = ref(false);
const commands = useActionCommands(() => target.value?.id ?? '');

const ownerOf = (action: ActionView) => (action.mine ? t('huvela.action_plans.actions.you') : action.owner.name ?? t('huvela.action_plans.unknown_person'));

async function complete(action: ActionView) {
  const confirmed = await confirm({
    title: t('huvela.action_plans.actions.complete_title', { title: action.title }),
    description: action.mine ? t('huvela.action_plans.actions.complete_description_mine') : t('huvela.action_plans.actions.complete_description', { name: ownerOf(action) }),
    confirmLabel: t('huvela.action_plans.actions.complete'),
  });
  if (!confirmed) return;
  target.value = action;
  const done = await commands.complete.run({}, { expectedVersion: action.version });
  if (!done) {
    toast.add({ title: commands.complete.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.action_plans.actions.completed'), color: 'success', icon: 'i-lucide-check' });
  emit('changed');
}

function change(action: ActionView, mode: 'reschedule' | 'drop') {
  target.value = action;
  changeMode.value = mode;
  changeOpen.value = true;
}

function menuOf(action: ActionView) {
  const items: { label: string; icon: string; color?: 'error'; onSelect: () => void }[] = [];
  if (action.can.reschedule) items.push({ label: t('huvela.action_plans.reschedule.action'), icon: 'i-lucide-calendar-clock', onSelect: () => change(action, 'reschedule') });
  if (action.can.drop) items.push({ label: t('huvela.action_plans.drop.action'), icon: 'i-lucide-ban', color: 'error' as const, onSelect: () => change(action, 'drop') });
  return [items];
}
</script>

<template>
  <div>
    <p
      v-if="plan.actions.length === 0"
      class="text-sm text-muted"
    >
      {{ plan.access === 'summary' ? t('huvela.action_plans.actions.none_mine') : t('huvela.action_plans.actions.empty') }}
    </p>
    <ul
      v-else
      class="flex flex-col divide-y divide-default rounded-md border border-default"
    >
      <li
        v-for="action in plan.actions"
        :key="action.id"
        class="flex min-h-16 flex-col gap-3 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
      >
        <div class="flex min-w-0 flex-col gap-1">
          <span
            class="font-medium text-highlighted"
            :class="{ 'line-through': action.state === 'dropped' }"
          >{{ action.title }}</span>
          <span class="text-sm text-muted">
            {{ ownerOf(action) }} · {{ t('huvela.action_plans.actions.due', { date: format.date(action.dueOn) }) }}
            <template v-if="action.originalDueOn">
              · {{ t('huvela.action_plans.actions.first_due', { date: format.date(action.originalDueOn) }) }}
            </template>
          </span>
          <span
            v-if="action.dropReason"
            class="text-sm text-muted"
          >{{ action.dropReason }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="t(`huvela.action_plans.action_badges.${actionBadge(action).key}`)"
            :color="actionBadge(action).color"
            :icon="actionBadge(action).icon"
            variant="subtle"
          />
          <UButton
            v-if="action.can.complete"
            :label="t('huvela.action_plans.actions.complete')"
            icon="i-lucide-check"
            color="neutral"
            variant="outline"
            :loading="commands.complete.pending && target?.id === action.id"
            @click="complete(action)"
          />
          <UDropdownMenu
            v-if="action.can.reschedule || action.can.drop"
            :items="menuOf(action)"
            :content="{ align: 'end' }"
          >
            <ImansIconButton
              icon="i-lucide-ellipsis-vertical"
              :label="t('huvela.action_plans.actions.menu', { title: action.title })"
              variant="ghost"
            />
          </UDropdownMenu>
        </div>
      </li>
    </ul>
    <ActionChangeForm
      v-model:open="changeOpen"
      :action="target"
      :mode="changeMode"
      @saved="emit('changed')"
    />
  </div>
</template>
