<script setup lang="ts">
/**
 * Journey Templates (`/huvela/settings/journeys`): the templates of each kind in the order
 * selection tries them, the shipped catch-all always last, with their state and the version in
 * force; HR moves one up or down, opens the editor or starts a new template. Milestones, lead days,
 * Departure Factors, former-worker access and employer signatories join with their groups.
 */
import { computed } from 'vue';
import { JOURNEY_KINDS, type JourneyKind, type TemplateSummary, useJourneyCommands, useJourneyTemplates } from '../../../../areas/journeys';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.journeys.nav.settings' }],
  permission: 'huvela.journeys.configure',
});

const { t } = useI18n();
const format = useTimeFormat();
const list = useJourneyTemplates();
const commands = useJourneyCommands();

const byKind = computed(() => JOURNEY_KINDS.map(kind => ({ kind, templates: (list.data ?? []).filter(item => item.kind === kind) })));
const active = (templates: readonly TemplateSummary[]) => templates.filter(item => item.state !== 'retired');

async function move(kind: JourneyKind, templates: readonly TemplateSummary[], id: string, step: number): Promise<void> {
  const order = active(templates).filter(item => !item.catchAll).map(item => item.id);
  const index = order.indexOf(id);
  const target = index + step;
  if (index < 0 || target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target]!, order[index]!];
  const catchAll = active(templates).filter(item => item.catchAll).map(item => item.id);
  const done = await commands.reorder.run({ kind, templateIds: [...order, ...catchAll] });
  if (done) await list.refresh();
}

function stateLabel(item: TemplateSummary): string {
  if (item.state === 'published' && item.publishedNumber) {
    return t('huvela.journeys.engine.templates.published', { number: item.publishedNumber, date: item.publishedAt ? format.instant(item.publishedAt) : '' });
  }
  return t(`huvela.journeys.engine.templates.states.${item.state}`);
}
</script>

<template>
  <ImansPage
    id="huvela-settings-journeys"
    width="wide"
  >
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-route', title: t('huvela.journeys.engine.templates.empty_title'), description: t('huvela.journeys.engine.templates.empty_description') }"
    >
      <template #default>
        <div class="flex flex-col gap-8">
          <ImansFormError :message="commands.reorder.message ?? null" />
          <section
            v-for="group in byKind"
            :key="group.kind"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t(`huvela.journeys.engine.kinds.${group.kind}`)">
              <template #actions>
                <UButton
                  :label="t('huvela.journeys.engine.templates.new')"
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="outline"
                  :to="`/huvela/settings/journeys/templates/new?kind=${group.kind}`"
                />
              </template>
            </ImansSectionHeader>
            <ul
              role="list"
              class="flex flex-col divide-y divide-default rounded-md border border-default"
            >
              <li
                v-for="item in group.templates"
                :key="item.id"
                class="flex min-h-16 flex-col gap-2 p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <NuxtLink
                  :to="`/huvela/settings/journeys/templates/${item.id}`"
                  class="flex flex-col gap-1 hover:underline"
                >
                  <span class="font-medium text-highlighted">{{ item.name }}</span>
                  <span class="text-sm text-muted">
                    {{ stateLabel(item) }}
                    <template v-if="item.hasDraft"> · {{ t('huvela.journeys.engine.templates.has_draft') }}</template>
                    <template v-if="item.catchAll"> · {{ t('huvela.journeys.engine.templates.catch_all') }}</template>
                  </span>
                </NuxtLink>
                <div
                  v-if="item.state !== 'retired' && !item.catchAll"
                  class="flex gap-1"
                >
                  <ImansIconButton
                    icon="i-lucide-arrow-up"
                    :label="t('huvela.journeys.engine.templates.earlier')"
                    @click="move(group.kind, group.templates, item.id, -1)"
                  />
                  <ImansIconButton
                    icon="i-lucide-arrow-down"
                    :label="t('huvela.journeys.engine.templates.later')"
                    @click="move(group.kind, group.templates, item.id, 1)"
                  />
                </div>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
