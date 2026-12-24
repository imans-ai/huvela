<script setup lang="ts">
/**
 * For me › While I am away (`/huvela/me/away`): one Substitute for every kind of request, for a
 * period. The fixed statement says what it covers (the approval steps waiting for the viewer) and
 * what it does not (the team's data, starting requests, the viewer's own requests). Empty state:
 * name a Substitute; active state: who, when, and ending it. Phone-first: no tables, one column.
 */
import { ref } from 'vue';
import { AwayForm, type AwayRow, useMyAway } from '../../../kernel/approvals';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.approvals.nav.away' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useTimeFormat();
const confirm = useImansConfirm();
const toast = useToast();
const away = useMyAway();
const formOpen = ref(false);
const ending = useHuvelaCommand<Record<string, never>, unknown>('POST', '/api/huvela/ui/approvals/away/end');
const COVERS = ['seats', 'every_type', 'period'] as const;
const EXCLUDES = ['team_data', 'starting', 'own_requests'] as const;
const STATE_COLORS = { scheduled: 'info', in_force: 'success' } as const;

async function end(row: AwayRow) {
  const name = row.substituteName ?? '';
  const confirmed = await confirm({
    title: t('huvela.approvals.away.end.title'),
    description: t('huvela.approvals.away.end.description', { name }),
    confirmLabel: t('huvela.approvals.away.end.confirm'),
    destructive: true,
  });
  if (!confirmed) return;
  const done = await ending.run({}, { expectedVersion: row.version });
  if (!done) {
    toast.add({ title: ending.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.approvals.away.end.done'), color: 'success', icon: 'i-lucide-check' });
  await away.refresh();
}

async function saved() {
  toast.add({ title: t('huvela.approvals.away.form.done'), color: 'success', icon: 'i-lucide-check' });
  await away.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-away"
    width="medium"
  >
    <div class="flex flex-col gap-8">
      <section class="flex flex-col gap-3">
        <ImansSectionHeader
          :title="t('huvela.approvals.away.statement.title')"
          :description="t('huvela.approvals.away.statement.description')"
        />
        <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-2">
          <div class="flex flex-col gap-2">
            <h3 class="font-medium text-highlighted">
              {{ t('huvela.approvals.away.statement.covers_title') }}
            </h3>
            <ul
              role="list"
              class="flex flex-col gap-2 text-default"
            >
              <li
                v-for="item in COVERS"
                :key="item"
                class="flex items-start gap-2"
              >
                <UIcon
                  name="i-lucide-check"
                  class="mt-1 size-4 shrink-0 text-success"
                  aria-hidden="true"
                />
                {{ t(`huvela.approvals.away.statement.covers.${item}`) }}
              </li>
            </ul>
          </div>
          <div class="flex flex-col gap-2">
            <h3 class="font-medium text-highlighted">
              {{ t('huvela.approvals.away.statement.excludes_title') }}
            </h3>
            <ul
              role="list"
              class="flex flex-col gap-2 text-default"
            >
              <li
                v-for="item in EXCLUDES"
                :key="item"
                class="flex items-start gap-2"
              >
                <UIcon
                  name="i-lucide-x"
                  class="mt-1 size-4 shrink-0 text-muted"
                  aria-hidden="true"
                />
                {{ t(`huvela.approvals.away.statement.excludes.${item}`) }}
              </li>
            </ul>
          </div>
        </div>
        <p class="text-sm text-muted">
          {{ t('huvela.approvals.away.statement.rules') }}
        </p>
      </section>
      <section class="flex flex-col gap-3">
        <ImansSectionHeader :title="t('huvela.approvals.away.current.title')" />
        <HuvelaRegion
          :query="away"
          :empty="{ icon: 'i-lucide-plane', title: t('huvela.approvals.away.empty.title'), description: t('huvela.approvals.away.empty.description'), actionLabel: t('huvela.approvals.away.empty.action') }"
          @empty-action="formOpen = true"
        >
          <template #default="{ data }">
            <div
              v-if="data"
              class="flex flex-col gap-4 rounded-md border border-default bg-default p-4"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="font-medium text-highlighted">{{ data.substituteName ?? t('huvela.approvals.away.unknown_person') }}</span>
                <UBadge
                  :label="t(`huvela.approvals.away.states.${data.state}`)"
                  :color="STATE_COLORS[data.state]"
                  variant="subtle"
                />
              </div>
              <dl class="grid grid-cols-1 gap-2 text-default">
                <div class="flex flex-col">
                  <dt class="text-sm text-muted">
                    {{ t('huvela.approvals.away.fields.from') }}
                  </dt>
                  <dd>{{ format.date(data.from) }}</dd>
                </div>
                <div class="flex flex-col">
                  <dt class="text-sm text-muted">
                    {{ t('huvela.approvals.away.fields.to') }}
                  </dt>
                  <dd>{{ format.date(data.to) }}</dd>
                </div>
                <div
                  v-if="data.reason"
                  class="flex flex-col"
                >
                  <dt class="text-sm text-muted">
                    {{ t('huvela.approvals.away.fields.reason') }}
                  </dt>
                  <dd>{{ data.reason }}</dd>
                </div>
              </dl>
              <div class="flex justify-end">
                <UButton
                  :label="t('huvela.approvals.away.end.action')"
                  color="neutral"
                  variant="outline"
                  :loading="ending.pending"
                  @click="end(data)"
                />
              </div>
            </div>
          </template>
        </HuvelaRegion>
      </section>
    </div>
    <AwayForm
      v-model:open="formOpen"
      @saved="saved"
    />
  </ImansPage>
</template>
