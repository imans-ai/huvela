<script setup lang="ts">
/**
 * Talent › Review programmes (`/huvela/performance/programmes`): every Review Programme with its
 * anchor, template, state and the reviews it enrolled; a new programme, from scratch or from a
 * Country Pack preset; a row opens its form, and the row menu activates, pauses, resumes or retires
 * it, each confirmed. A preset is never on by itself: a programme made from it starts as a draft.
 * The reviews a programme enrols are in the cycles list, one cycle per anchor month. On a phone
 * each programme is a block with the same facts.
 */
import { computed, ref } from 'vue';
import { type ProgrammeState, type ProgrammeView, ProgrammeForm, localized, useProgrammeCommands, useProgrammes } from '../../../areas/performance';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.nav.programmes' }],
  permission: 'huvela.performance.configure',
});

const { t, locale } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const programmes = useProgrammes();
const formOpen = ref(false);
const editing = ref<ProgrammeView | null>(null);
const target = ref('');
const commands = useProgrammeCommands(target);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.performance.programmes.name') },
  { accessorKey: 'anchor', header: t('huvela.performance.programmes.anchor') },
  { accessorKey: 'template', header: t('huvela.performance.programmes.template') },
  { accessorKey: 'state', header: t('huvela.performance.cycles.state') },
  { accessorKey: 'reviews', header: t('huvela.performance.programmes.reviews') },
  { id: 'actions', header: t('huvela.performance.programmes.actions') },
]);

function openForm(programme: ProgrammeView | null): void {
  editing.value = programme;
  formOpen.value = true;
}

const anchorOf = (programme: ProgrammeView): string => {
  const label = programme.anchor.labelKey ? t(programme.anchor.labelKey) : programme.anchor.kind;
  const months = Number(programme.anchor.parameters.months ?? 0);
  const days = Number(programme.anchor.parameters.days ?? 0);
  if (programme.anchor.kind !== 'admission' || (months === 0 && days === 0)) return label;
  return t('huvela.performance.programmes.after_admission', { months, days });
};

const reviewsOf = (programme: ProgrammeView) => t('huvela.performance.programmes.reviews_count', {
  pending: programme.reviews.pending,
  running: programme.reviews.running,
  ended: programme.reviews.ended,
});

/** The moves a state allows, in menu order. */
const MOVES: Readonly<Record<ProgrammeState, readonly ProgrammeState[]>> = {
  draft: ['active', 'retired'],
  active: ['paused', 'retired'],
  paused: ['active', 'retired'],
  retired: [],
};

async function move(programme: ProgrammeView, state: ProgrammeState): Promise<void> {
  const confirmed = await confirm({
    title: t(`huvela.performance.programmes.move.${programme.state === 'paused' && state === 'active' ? 'resume' : state}_title`, { name: programme.name }),
    description: t(`huvela.performance.programmes.move.${programme.state === 'paused' && state === 'active' ? 'resume' : state}_description`),
    confirmLabel: t(`huvela.performance.programmes.move.${programme.state === 'paused' && state === 'active' ? 'resume' : state}`),
    destructive: state === 'retired',
  });
  if (!confirmed) return;
  target.value = programme.id;
  const done = await commands.setState.run({ state }, { expectedVersion: programme.version });
  if (!done) {
    toast.add({ title: commands.setState.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t(`huvela.performance.programmes.moved.${done.state}`, { name: done.name }), color: 'success' });
  await programmes.refresh();
}

function rowActions(programme: ProgrammeView) {
  const moves = MOVES[programme.state].map(state => ({
    label: t(`huvela.performance.programmes.move.${programme.state === 'paused' && state === 'active' ? 'resume' : state}`),
    icon: state === 'active' ? 'i-lucide-play' : state === 'paused' ? 'i-lucide-pause' : 'i-lucide-archive',
    onSelect: () => move(programme, state),
  }));
  const edit = programme.state === 'retired' ? [] : [{ label: t('huvela.performance.programmes.edit'), icon: 'i-lucide-pencil', onSelect: () => openForm(programme) }];
  return [...edit, ...moves];
}

const stateColor = (state: ProgrammeState) => (state === 'active' ? 'success' : state === 'paused' ? 'warning' : 'neutral');
</script>

<template>
  <ImansPage
    id="huvela-performance-programmes"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-repeat"
        :title="t('huvela.performance.nav.programmes')"
        :description="t('huvela.performance.nav.programmes_description')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <UButton
        class="self-start"
        icon="i-lucide-plus"
        :label="t('huvela.performance.programmes.new')"
        @click="openForm(null)"
      />
      <HuvelaRegion
        :query="programmes"
        :empty="{ icon: 'i-lucide-repeat', title: t('huvela.performance.programmes.empty.title'), description: t('huvela.performance.programmes.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.performance.nav.programmes')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="columns"
                :caption="t('huvela.performance.nav.programmes')"
              >
                <template #name-cell="{ row }">
                  <span class="flex flex-col">
                    <button
                      type="button"
                      class="text-left font-medium text-highlighted hover:underline"
                      @click="openForm(row.original)"
                    >
                      {{ row.original.name }}
                    </button>
                    <span
                      v-if="row.original.preset"
                      class="text-sm text-muted"
                    >
                      {{ t('huvela.performance.programmes.from_preset', { preset: row.original.preset.labelKey ? t(row.original.preset.labelKey) : row.original.preset.code }) }}
                    </span>
                  </span>
                </template>
                <template #anchor-cell="{ row }">
                  {{ anchorOf(row.original) }}
                </template>
                <template #template-cell="{ row }">
                  {{ localized(row.original.template.name, locale) }}
                  <span
                    v-if="!row.original.template.current"
                    class="text-sm text-muted"
                  >
                    · {{ t('huvela.performance.templates.never_published') }}
                  </span>
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    :color="stateColor(row.original.state)"
                    variant="subtle"
                    :label="t(`huvela.performance.programme_states.${row.original.state}`)"
                  />
                </template>
                <template #reviews-cell="{ row }">
                  {{ reviewsOf(row.original) }}
                </template>
                <template #actions-cell="{ row }">
                  <UDropdownMenu
                    v-if="rowActions(row.original).length > 0"
                    :items="rowActions(row.original)"
                    :content="{ align: 'end' }"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.performance.programmes.menu', { name: row.original.name })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex items-start justify-between gap-2 py-3">
                <button
                  type="button"
                  class="flex min-h-16 flex-col gap-1 text-left"
                  @click="openForm(row)"
                >
                  <span class="font-medium text-highlighted">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ anchorOf(row) }} · {{ localized(row.template.name, locale) }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.performance.programme_states.${row.state}`) }} · {{ reviewsOf(row) }}</span>
                </button>
                <UDropdownMenu
                  v-if="rowActions(row).length > 0"
                  :items="rowActions(row)"
                  :content="{ align: 'end' }"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t('huvela.performance.programmes.menu', { name: row.name })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <ProgrammeForm
      v-model:open="formOpen"
      :programme="editing"
      @saved="programmes.refresh()"
    />
  </ImansPage>
</template>
