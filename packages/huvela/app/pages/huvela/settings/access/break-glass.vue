<script setup lang="ts">
/**
 * Settings → Break-glass (ADR 0008): a short Grant to oneself in an emergency, with a reason that
 * reviewers are told about at once. Lists the viewer's own open break-glass, which they may close
 * early. It never reaches clinical health or whistleblowing identity.
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import { BreakGlassForm, type GrantRow, useAccess, useEnd } from '../../../../kernel/access';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.access.nav.break_glass' }],
  permission: 'huvela.access.break_glass',
});

const { t } = useI18n();
const format = useTimeFormat();
const { query } = useAccess();
const closing = useEnd('break-glass');
const open = computed(() => (query.data?.grants ?? []).filter(grant => grant.kind === 'break_glass'));

async function close(grant: GrantRow) {
  if (await closing.run(grant, format.instant(grant.startsAt))) await query.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-access-break-glass"
    width="narrow"
  >
    <div class="flex flex-col gap-6">
      <UAlert
        color="warning"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('huvela.access.break_glass.warning_title')"
        :description="t('huvela.access.break_glass.warning')"
      />
      <HuvelaRegion :query="query">
        <template #default>
          <section
            v-if="open.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t('huvela.access.break_glass.open_title')" />
            <UCard
              v-for="grant in open"
              :key="grant.id"
            >
              <div class="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between">
                <div class="flex flex-col">
                  <span class="font-medium text-highlighted">
                    {{ t('huvela.access.break_glass.until', { time: grant.endsAt ? format.instant(grant.endsAt) : '' }) }}
                  </span>
                  <span class="text-sm text-muted">
                    {{ grant.reason }}
                  </span>
                </div>
                <UButton
                  :label="t('huvela.access.break_glass.close')"
                  color="neutral"
                  variant="outline"
                  :loading="closing.pending"
                  @click="close(grant)"
                />
              </div>
            </UCard>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.access.break_glass.request_title')"
              :description="t('huvela.access.break_glass.request_description')"
            />
            <BreakGlassForm @opened="query.refresh()" />
          </section>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
