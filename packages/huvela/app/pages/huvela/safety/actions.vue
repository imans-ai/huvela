<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useAccess } from '../../../kernel/access';
import { ActionLifecycleForm, PreventionCreateForm } from '../../../areas/safety';
/**
 * The action register (`/huvela/safety/actions`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.actions' }],
  permission: 'huvela.safety.view',
});

const { t } = useI18n();
const access = useAccess();
const canManage = computed(() => access.mayOpen('huvela.safety.actions_manage'));
const partial = ref(false);
const list = useHuvelaQuery<{ id: string; version: number; titleKey: string; dueOn: string; originalDueOn: string; verificationDueOn: string | null; result: string | null; state: string; overdue: boolean }[]>('/api/huvela/ui/safety/actions', { isEmpty: rows => !rows.length });
</script>

<template>
  <ImansPage
    id="huvela-safety-actions"
    width="full"
  >
    <PreventionCreateForm
      v-if="canManage"
      record="actions"
      @saved="list.refresh()"
    />
    <p
      v-if="partial"
      role="status"
    >
      {{ t('huvela.safetyActions.verificationEffect.partial') }}
    </p>
    <HuvelaRegion :query="list">
      <template #default="{ data }">
        <ul class="grid gap-4">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <p>{{ t(row.titleKey) }}</p>
            <p>{{ t(`huvela.safetyActions.states.${row.state}`) }} · {{ row.dueOn }}</p>
            <p v-if="row.originalDueOn !== row.dueOn">
              {{ t('huvela.safetyActions.originalDueOn', { date: row.originalDueOn }) }}
            </p>
            <p v-if="row.state === 'done' && row.verificationDueOn">
              {{ t('huvela.safetyActions.verificationDueOn', { date: row.verificationDueOn }) }}
            </p>
            <p v-if="row.result">
              {{ t(`huvela.safetyActions.verification.${row.result}`) }}
            </p>
            <UBadge
              v-if="row.overdue"
              color="warning"
            >
              {{ t('huvela.safetyActions.overdue') }}
            </UBadge>
            <ActionLifecycleForm
              v-if="canManage && ['open', 'done'].includes(row.state)"
              :row="row"
              @saved="list.refresh()"
              @partial="partial = true"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
