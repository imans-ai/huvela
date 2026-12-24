<script setup lang="ts">
/**
 * Recurring Pay Elements across people (`/huvela/pay/recurring`). The lines in force or scheduled,
 * or the ended ones, of every relationship the viewer reaches, each with its terms, origin, days
 * and status. "Start an element" opens the form of an operational line (a deduction rests on a
 * Deduction Authorisation); lines written by commands can be changed or ended from a day.
 * Contractual lines change only through a Movement, whose form has the contractual elements step.
 *
 * Phone: one block per line (`HuvelaTable`), actions at the default size.
 */
import { RecurringElementsList, RecurringLineForm, type RecurringView, StartRecurringForm, useRecurringList } from '../../../areas/pay';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.recurring' }],
  permission: 'huvela.pay.view',
});

const { t } = useI18n();
const session = useImansSession();
const status = ref<'active' | 'ended'>('active');
const lines = useRecurringList(status);
const manage = computed(() => session.can('huvela.pay.manage'));
const startOpen = ref(false);
const editing = ref<RecurringView | null>(null);
const mode = ref<'change' | 'end'>('change');
const lineOpen = ref(false);

const statusItems = computed(() => [
  { value: 'active' as const, label: t('huvela.pay.recurring.list.filter_active') },
  { value: 'ended' as const, label: t('huvela.pay.recurring.list.filter_ended') },
]);

function open(row: RecurringView, next: 'change' | 'end') {
  editing.value = row;
  mode.value = next;
  lineOpen.value = true;
}

const empty = computed(() => ({ icon: 'i-lucide-repeat', title: t('huvela.pay.recurring.list.empty_title'), description: t('huvela.pay.recurring.list.empty_description') }));
</script>

<template>
  <ImansPage
    id="huvela-pay-recurring"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-repeat"
        :title="t('huvela.pay.nav.recurring')"
        :description="t('huvela.pay.recurring.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="status"
            :items="statusItems"
            :aria-label="t('huvela.pay.recurring.list.filter')"
          />
        </template>
        <template #actions>
          <UButton
            v-if="manage"
            :label="t('huvela.pay.recurring.start.open')"
            icon="i-lucide-plus"
            color="primary"
            @click="startOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="lines"
      :empty="empty"
    >
      <template #default="{ data }">
        <RecurringElementsList
          :rows="data"
          show-person
          :manage="manage"
          @change="open($event, 'change')"
          @end="open($event, 'end')"
        />
      </template>
    </HuvelaRegion>
    <StartRecurringForm
      v-model:open="startOpen"
      @saved="lines.refresh()"
    />
    <RecurringLineForm
      v-model:open="lineOpen"
      :line="editing"
      :mode="mode"
      @saved="lines.refresh()"
    />
  </ImansPage>
</template>
