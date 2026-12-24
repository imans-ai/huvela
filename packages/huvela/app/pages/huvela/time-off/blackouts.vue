<script setup lang="ts">
/**
 * Time off › Blackout Periods (`/huvela/time-off/blackouts`): the dates in which worker requests
 * are refused (a block) or warned (a warning), each with its scope, the categories it is about and
 * the people it never applies to. A block never stops HR recording, employer programming or a
 * protected type, and the page says so. Holders of `huvela.time_off.configure` add, change and end
 * them; ending asks for confirmation. On a phone the list is one block per Blackout Period and the
 * form takes the full width.
 */
import { computed, ref } from 'vue';
import { BlackoutForm, type BlackoutView, useBlackoutPeriods, useEndBlackout } from '../../../areas/time-off';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.time_off_collective.page.title', to: '/huvela/time-off/collective' },
    { labelKey: 'huvela.time_off_collective.blackouts.title' },
  ],
  permission: 'huvela.time_off.view',
});

const { t } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const format = useTimeFormat();
const session = useImansSession();
const canConfigure = computed(() => session.can('huvela.time_off.configure'));
const KEY = 'huvela.time_off_collective.blackouts';

const includeEnded = ref(false);
const list = useBlackoutPeriods(() => ({ includeEnded: includeEnded.value }));
const editing = ref<BlackoutView | null>(null);
const formOpen = ref(false);
const ending = ref<BlackoutView | null>(null);
const end = useEndBlackout(() => ending.value?.id ?? '');

function openForm(row: BlackoutView | null) {
  editing.value = row;
  formOpen.value = true;
}

async function saved() {
  toast.add({ title: t(`${KEY}.saved`), color: 'success', icon: 'i-lucide-check' });
  await list.refresh();
}

async function onEnd(row: BlackoutView) {
  const yes = await confirm({
    title: t(`${KEY}.end.title`),
    description: t(`${KEY}.end.description`, { name: row.name }),
    confirmLabel: t(`${KEY}.end.confirm`),
    destructive: true,
  });
  if (!yes) return;
  ending.value = row;
  const done = await end.run({}, { expectedVersion: row.version });
  ending.value = null;
  if (!done) {
    toast.add({ title: end.message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.end.done`), color: 'success', icon: 'i-lucide-check' });
  await list.refresh();
}

const scopeLabel = (row: BlackoutView) => t(`${KEY}.scope_line.${row.scopeKind}`, { name: row.scopeName ?? t('huvela.time_off_collective.scope_unknown') });
const datesLabel = (row: BlackoutView) => `${format.date(row.startsOn)} – ${format.date(row.endsOn)}`;
const aboutLabel = (row: BlackoutView) => {
  const categories = row.categories.map(category => t(`huvela.time_off.categories.${category}`));
  if (row.typeCodes.length > 0) categories.push(t(`${KEY}.form.type_count`, { count: row.typeCodes.length }, row.typeCodes.length));
  return categories.length === 0 ? t(`${KEY}.every_type`) : categories.join(', ');
};
const exceptionsLabel = (row: BlackoutView) => (row.exceptions.length === 0
  ? null
  : t(`${KEY}.exceptions_line`, { names: row.exceptions.map(item => item.personName ?? t(`${KEY}.form.exception_hidden`)).join(', ') }));
const effectColor = (row: BlackoutView) => (row.active ? 'warning' : 'neutral');
const effectLabel = (row: BlackoutView) => (row.active ? t(`${KEY}.effects.${row.effect}`) : t(`${KEY}.ended`));

const columns = computed(() => [
  { accessorKey: 'name', header: t(`${KEY}.columns.name`) },
  { id: 'scope', header: t(`${KEY}.columns.scope`) },
  { id: 'dates', header: t(`${KEY}.columns.dates`) },
  { id: 'effect', header: t(`${KEY}.columns.effect`) },
  { id: 'actions', header: t(`${KEY}.columns.actions`) },
]);
const empty = computed(() => ({ icon: 'i-lucide-calendar-x', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));
</script>

<template>
  <ImansPage
    id="huvela-time-off-blackouts"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-calendar-x"
        :title="t(`${KEY}.title`)"
        :description="t(`${KEY}.intro`)"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USwitch
            v-model="includeEnded"
            :label="t(`${KEY}.include_ended`)"
          />
        </template>
        <template #actions>
          <UButton
            v-if="canConfigure"
            :label="t(`${KEY}.new`)"
            icon="i-lucide-plus"
            color="primary"
            @click="openForm(null)"
          />
        </template>
      </ImansToolbar>
    </template>

    <HuvelaRegion
      :query="list"
      :empty="empty"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data.items"
          :caption="t(`${KEY}.title`)"
        >
          <template #table>
            <UTable
              :data="[...data.items]"
              :columns="columns"
              :caption="t(`${KEY}.title`)"
            >
              <template #name-cell="{ row }">
                <div class="flex flex-col whitespace-normal">
                  <span class="font-medium text-highlighted">{{ row.original.name }}</span>
                  <span class="text-sm text-muted">{{ aboutLabel(row.original) }}</span>
                  <span
                    v-if="exceptionsLabel(row.original)"
                    class="text-sm text-muted"
                  >{{ exceptionsLabel(row.original) }}</span>
                </div>
              </template>
              <template #scope-cell="{ row }">
                <span class="whitespace-normal">{{ scopeLabel(row.original) }}</span>
              </template>
              <template #dates-cell="{ row }">
                {{ datesLabel(row.original) }}
              </template>
              <template #effect-cell="{ row }">
                <UBadge
                  :label="effectLabel(row.original)"
                  :color="effectColor(row.original)"
                  :icon="row.original.effect === 'block' ? 'i-lucide-ban' : 'i-lucide-triangle-alert'"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="canConfigure && row.original.active"
                  class="flex justify-end gap-2"
                >
                  <UButton
                    :label="t(`${KEY}.edit`)"
                    :aria-label="t(`${KEY}.edit_named`, { name: row.original.name })"
                    color="neutral"
                    variant="ghost"
                    @click="openForm(row.original)"
                  />
                  <UButton
                    :label="t(`${KEY}.end.action`)"
                    :aria-label="t(`${KEY}.end.named`, { name: row.original.name })"
                    color="neutral"
                    variant="ghost"
                    :loading="end.pending && ending?.id === row.original.id"
                    @click="onEnd(row.original)"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-1 py-3">
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-default">{{ scopeLabel(row) }}</span>
              <span class="text-sm text-default">{{ datesLabel(row) }}</span>
              <span class="text-sm text-muted">{{ aboutLabel(row) }}</span>
              <span
                v-if="exceptionsLabel(row)"
                class="text-sm text-muted"
              >{{ exceptionsLabel(row) }}</span>
              <UBadge
                class="self-start"
                :label="effectLabel(row)"
                :color="effectColor(row)"
                :icon="row.effect === 'block' ? 'i-lucide-ban' : 'i-lucide-triangle-alert'"
                variant="subtle"
              />
              <div
                v-if="canConfigure && row.active"
                class="flex flex-col gap-2"
              >
                <UButton
                  :label="t(`${KEY}.edit`)"
                  color="neutral"
                  variant="outline"
                  class="min-h-16 justify-center"
                  @click="openForm(row)"
                />
                <UButton
                  :label="t(`${KEY}.end.action`)"
                  color="neutral"
                  variant="ghost"
                  class="min-h-16 justify-center"
                  @click="onEnd(row)"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>

    <BlackoutForm
      v-model:open="formOpen"
      :blackout="editing"
      @saved="saved"
    />
  </ImansPage>
</template>
