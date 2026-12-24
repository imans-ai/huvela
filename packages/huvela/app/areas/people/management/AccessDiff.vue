<script setup lang="ts">
/**
 * The access diff of an appointment (ADR 0016, "Consequences"), shown before it is confirmed:
 *
 * - for the manager access the change touches, how many of the people it touches have a manager
 *   before and after, with the pairs gained and lost in words and icons;
 * - a `DiffPane` group per manager whose reports change (and one for the people left without a
 *   manager, or given one), by how they manage;
 * - "Show names" opens the named list, the twin of the counts: one line per person, with the
 *   manager before and after.
 *
 * The server decides what the viewer may see: people outside their population arrive only as a
 * count, shown as such and never spread over the managers. Counts come from `accessDiffView`.
 */
import { computed, ref, useId } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import { DiffPane } from '../../../kernel/visual';
import { type AccessHolder, accessDiffView, holderGroups } from './access-diff';
import { type AppointmentAccessDiff, type DiffManager, sourceKey } from './types';

const props = defineProps<{ diff: AppointmentAccessDiff }>();

const { t } = useI18n();
const format = useTimeFormat();
const namesId = useId();
const showNames = ref(false);

const view = computed(() => accessDiffView(props.diff));
const unknown = () => t('huvela.people.management.unknown_person');
const gained = (count: number) => t('huvela.people.management.diff.gained', { count }, count);
const lost = (count: number) => t('huvela.people.management.diff.lost', { count }, count);
const people = (count: number) => t('huvela.people.management.diff.count', { count }, count);

const groups = computed(() => holderGroups(view.value, {
  holder: (holder: AccessHolder) => t('huvela.people.management.diff.holder', { name: holder.name ?? unknown(), gained: gained(holder.gained), lost: lost(holder.lost) }),
  unmanaged: t('huvela.people.management.diff.unmanaged'),
  source: source => t(`huvela.people.management.diff.as.${source}`),
  people: t('huvela.people.management.diff.people'),
  count: people,
}));

const managerText = (manager: DiffManager | null) => (manager
  ? `${manager.name ?? unknown()} (${t(sourceKey(manager.source))})`
  : t('huvela.people.management.diff.nobody'));
</script>

<template>
  <section
    class="@container flex flex-col gap-4"
    :aria-label="t('huvela.people.management.diff.title')"
  >
    <div class="flex flex-col gap-1">
      <h3 class="text-sm font-medium text-highlighted">
        {{ t('huvela.people.management.diff.title') }}
      </h3>
      <p class="text-sm text-muted">
        {{ t('huvela.people.management.diff.intro', { on: format.date(view.on) }) }}
      </p>
    </div>
    <p
      v-if="view.empty"
      class="text-sm text-muted"
    >
      {{ t('huvela.people.management.diff.none') }}
    </p>
    <template v-else>
      <div class="flex flex-col gap-3 rounded-md border border-default p-3">
        <div class="flex flex-col gap-1">
          <span class="font-medium text-highlighted">{{ t('huvela.people.management.diff.capability.manager') }}</span>
          <span class="text-sm text-muted">{{ t('huvela.people.management.diff.capability.manager_help') }}</span>
        </div>
        <dl class="grid grid-cols-2 gap-3 text-sm @3xl:grid-cols-4">
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.people.management.diff.before') }}
            </dt>
            <dd class="font-medium text-default">
              {{ people(view.reach.before) }}
            </dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="text-muted">
              {{ t('huvela.people.management.diff.after') }}
            </dt>
            <dd class="font-medium text-highlighted">
              {{ people(view.reach.after) }}
            </dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="sr-only">
              {{ t('huvela.people.management.diff.gained_label') }}
            </dt>
            <dd class="flex items-center gap-2 text-default">
              <UIcon
                name="i-lucide-user-plus"
                class="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              {{ gained(view.reach.gained) }}
            </dd>
          </div>
          <div class="flex flex-col gap-1">
            <dt class="sr-only">
              {{ t('huvela.people.management.diff.lost_label') }}
            </dt>
            <dd class="flex items-center gap-2 text-default">
              <UIcon
                name="i-lucide-user-minus"
                class="size-4 shrink-0 text-muted"
                aria-hidden="true"
              />
              {{ lost(view.reach.lost) }}
            </dd>
          </div>
        </dl>
        <p
          v-if="view.hidden > 0"
          class="flex items-center gap-2 text-sm text-muted"
        >
          <UIcon
            name="i-lucide-eye-off"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ t('huvela.people.management.diff.hidden', { count: view.hidden }, view.hidden) }}
        </p>
      </div>
      <div
        v-if="groups.length > 0"
        class="flex flex-col gap-2"
      >
        <h4 class="text-sm font-medium text-highlighted">
          {{ t('huvela.people.management.diff.by_manager') }}
        </h4>
        <DiffPane
          :groups="groups"
          :collapsed-unchanged="false"
        />
      </div>
      <div
        v-if="view.people > 0"
        class="flex flex-col gap-2"
      >
        <div>
          <UButton
            :label="showNames ? t('huvela.people.management.diff.hide_names') : t('huvela.people.management.diff.show_names')"
            :icon="showNames ? 'i-lucide-eye-off' : 'i-lucide-list'"
            color="neutral"
            variant="outline"
            :aria-expanded="showNames"
            :aria-controls="namesId"
            @click="showNames = !showNames"
          />
        </div>
        <ul
          v-show="showNames"
          :id="namesId"
          class="flex flex-col divide-y divide-default rounded-md border border-default"
          :aria-label="t('huvela.people.management.diff.named_title')"
        >
          <li
            v-for="change in diff.changes"
            :key="change.relationshipId"
            class="flex flex-col gap-1 p-3"
          >
            <span class="text-sm font-medium text-highlighted">{{ change.name ?? unknown() }}</span>
            <span class="text-sm text-muted">
              {{ t('huvela.people.management.diff.change', { before: managerText(change.before), after: managerText(change.after) }) }}
            </span>
          </li>
          <li
            v-if="view.hidden > 0"
            class="flex items-center gap-2 p-3 text-sm text-muted"
          >
            <UIcon
              name="i-lucide-eye-off"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('huvela.people.management.diff.hidden', { count: view.hidden }, view.hidden) }}
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>
