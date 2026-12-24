<script setup lang="ts">
/**
 * The Contact Window part of Settings › Notifications (ADR 0145): whether the Organization relaxed
 * the rule, and each Establishment's working window (the pack's default, its own hours, or no
 * single window). In-app notifications are written at once; e-mail and other external channels wait
 * for the person's working window once the installation can send them.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../screens';
import EstablishmentWindowForm from './EstablishmentWindowForm.vue';
import type { ContactWindowSettingsView, EstablishmentWindowView, WindowSpan } from './wire';

const { t } = useI18n();
const toast = useToast();
const settings = useHuvelaQuery<ContactWindowSettingsView>('/api/huvela/ui/notifications/contact-window');
const relax = useHuvelaCommand<{ relaxed: boolean }, { relaxed: boolean; version: number }>('POST', '/api/huvela/ui/notifications/contact-window');
const editing = ref<EstablishmentWindowView | null>(null);
const formOpen = ref(false);

const anyNotRelaxable = computed(() => settings.data?.establishments.some(item => !item.relaxable) ?? false);

async function setRelaxed(view: ContactWindowSettingsView, relaxed: boolean) {
  const saved = await relax.run({ relaxed }, { expectedVersion: view.version });
  if (!saved) toast.add({ title: relax.message, color: 'error', icon: 'i-lucide-circle-alert' });
  await settings.refresh();
}

function edit(establishment: EstablishmentWindowView) {
  editing.value = establishment;
  formOpen.value = true;
}

const hhmm = (time: string): string => time.slice(0, 5);

function spans(window: readonly WindowSpan[]): string[] {
  return window.map(span => t('huvela.notifications.contact_window.span', {
    day: t(`huvela.notifications.contact_window.days.${span.day}`),
    from: hhmm(span.from),
    to: hhmm(span.to),
  }));
}
</script>

<template>
  <section
    aria-labelledby="huvela-contact-window-title"
    class="flex flex-col gap-4"
  >
    <ImansSectionHeader
      id="huvela-contact-window-title"
      :title="t('huvela.notifications.contact_window.title')"
      :description="t('huvela.notifications.contact_window.intro')"
      :level="2"
    />
    <HuvelaRegion :query="settings">
      <template #default="{ data: view }">
        <div class="flex flex-col gap-4">
          <USwitch
            :model-value="view.relaxed"
            :label="t('huvela.notifications.contact_window.relaxed')"
            :description="anyNotRelaxable ? t('huvela.notifications.contact_window.relaxed_help_partial') : t('huvela.notifications.contact_window.relaxed_help')"
            :disabled="relax.pending"
            class="min-h-11"
            @update:model-value="(on) => setRelaxed(view, on)"
          />
          <p
            v-if="view.establishments.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.notifications.contact_window.no_establishments') }}
          </p>
          <ul
            v-else
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="item in view.establishments"
              :key="item.establishmentId"
              class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-heading text-base font-medium text-highlighted">{{ item.name }}</span>
                <UBadge
                  :label="t(`huvela.notifications.contact_window.settings.${item.setting}`)"
                  :color="item.setting === 'no_single_window' ? 'warning' : 'neutral'"
                  variant="subtle"
                />
                <UBadge
                  v-if="view.relaxed && !item.relaxable"
                  :label="t('huvela.notifications.contact_window.not_relaxable')"
                  color="neutral"
                  variant="outline"
                />
              </div>
              <p class="text-sm text-muted">
                {{ item.legalEntityName }}<template v-if="item.timeZone">
                  · {{ item.timeZone }}
                </template>
              </p>
              <p
                v-if="item.setting === 'no_single_window'"
                class="text-sm"
              >
                {{ t('huvela.notifications.contact_window.settings.no_single_window_help') }}
              </p>
              <ul
                v-else
                role="list"
                class="flex flex-col gap-1 text-sm"
              >
                <li
                  v-for="line in spans(item.window ?? item.defaultWindow)"
                  :key="line"
                >
                  {{ line }}
                </li>
              </ul>
              <div>
                <UButton
                  :label="t('huvela.notifications.contact_window.edit')"
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="outline"
                  @click="edit(item)"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
    <EstablishmentWindowForm
      v-model:open="formOpen"
      :establishment="editing"
      @saved="settings.refresh()"
    />
  </section>
</template>
