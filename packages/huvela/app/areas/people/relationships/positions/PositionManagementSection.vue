<script setup lang="ts">
/**
 * The Positions section of People settings (`/huvela/settings/people`, ADR 0017): whether position
 * management is on. Off by default; switching it on asks for confirmation, then creates one
 * Position per current Assignment and links them (the backfill), and says how many. From then on
 * every Assignment references a Position. It cannot be switched off here. After the switch, a panel
 * says what the backfill did: Positions created, Assignments linked, and those left without one
 * because no Establishment was recorded for them.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { type BackfillResult, useEnablePositions, useOrgSettings } from '../../../org';

const { t } = useI18n();
const settings = useOrgSettings();
const enable = useEnablePositions();
const toast = useToast();
const confirm = useImansConfirm();
const enabled = computed(() => settings.data?.positionManagement ?? false);
/** What the backfill did, shown once it ran. */
const backfill = ref<BackfillResult | null>(null);

async function switchOn() {
  const confirmed = await confirm({
    title: t('huvela.people.relationships_positions.settings.confirm_title'),
    description: t('huvela.people.relationships_positions.settings.confirm_description'),
    confirmLabel: t('huvela.people.relationships_positions.settings.turn_on'),
  });
  if (!confirmed) return;
  const result = await enable.run({});
  if (!result) return;
  backfill.value = result;
  toast.add({ title: t('huvela.people.relationships_positions.settings.enabled', { count: result.created }, result.created), color: 'success' });
  await settings.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.relationships_positions.settings.title')"
      :description="t('huvela.people.relationships_positions.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-col">
              <span class="text-sm font-medium text-highlighted">
                {{ t('huvela.people.relationships_positions.settings.switch') }}
              </span>
              <span class="text-sm text-muted">
                {{ enabled ? t('huvela.people.relationships_positions.settings.on') : t('huvela.people.relationships_positions.settings.off') }}
              </span>
            </div>
            <UButton
              v-if="!enabled"
              :label="t('huvela.people.relationships_positions.settings.turn_on')"
              icon="i-lucide-layout-grid"
              color="primary"
              :loading="enable.pending"
              @click="switchOn"
            />
            <UButton
              v-else
              :label="t('huvela.people.relationships_positions.settings.open_page')"
              icon="i-lucide-arrow-right"
              color="neutral"
              variant="outline"
              to="/huvela/org/positions"
            />
          </div>
          <UAlert
            v-if="backfill"
            color="success"
            variant="subtle"
            icon="i-lucide-layout-grid"
            :title="t('huvela.people.relationships_positions.settings.backfill_title')"
          >
            <template #description>
              <ul class="flex flex-col gap-1">
                <li>{{ t('huvela.people.relationships_positions.settings.backfill_created', { count: backfill.created }, backfill.created) }}</li>
                <li>{{ t('huvela.people.relationships_positions.settings.backfill_linked', { count: backfill.linked }, backfill.linked) }}</li>
                <li v-if="backfill.skipped > 0">
                  {{ t('huvela.people.relationships_positions.settings.backfill_skipped', { count: backfill.skipped }, backfill.skipped) }}
                </li>
              </ul>
            </template>
          </UAlert>
          <ImansFormError :message="enable.message" />
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
