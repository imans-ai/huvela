<script setup lang="ts">
/**
 * Deduction Authorisations (`/huvela/pay/authorisations`): the legal basis of every deduction the
 * viewer reaches with `payroll_restricted`, with its state today, the days it is valid, its limit
 * and the Payee it pays. "Record an authorisation" opens the form that asks for what the basis
 * needs; each row can be revoked from a day, and a basis that pays a third party keeps its Payee.
 *
 * Phone: one block per authorisation (`HuvelaTable`), actions at the default size.
 */
import { AuthorisationActionForm, type AuthorisationView, BASIS_NEEDS, RecordAuthorisationForm, authorisationColor, useAuthorisations } from '../../../areas/pay';
import { fractionToPercent } from '../../../kernel/rules';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.pay.nav.pay' }, { labelKey: 'huvela.pay.nav.authorisations' }],
  permission: 'huvela.payroll_restricted.read',
});

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const authorisations = useAuthorisations();
const manage = computed(() => session.can('huvela.pay.manage'));
const recordOpen = ref(false);
const acting = ref<AuthorisationView | null>(null);
const mode = ref<'revoke' | 'payee'>('revoke');
const actionOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.pay.authorisations.list.person') },
  { id: 'basis', header: t('huvela.pay.authorisations.list.basis') },
  { id: 'validity', header: t('huvela.pay.authorisations.list.validity') },
  { id: 'limit', header: t('huvela.pay.authorisations.list.limit') },
  { id: 'payee', header: t('huvela.pay.authorisations.list.payee') },
  { id: 'state', header: t('huvela.pay.authorisations.list.state') },
  ...(manage.value ? [{ id: 'actions', header: blankTableHeader }] : []),
]);

const basisText = (row: AuthorisationView) => (row.basis ? t(`huvela.pay.authorisations.bases.${row.basis}`) : '—');
const stateText = (row: AuthorisationView) => (row.state ? t(`huvela.pay.authorisations.states.${row.state}`) : '—');
const validity = (row: AuthorisationView) => (row.validUntil
  ? t('huvela.pay.authorisations.list.valid_between', { from: format.date(row.validFrom), to: format.date(row.validUntil) })
  : t('huvela.pay.authorisations.list.from', { date: format.date(row.validFrom) }));

function limitText(row: AuthorisationView): string {
  if (!row.limitKind) return '—';
  if (row.limitKind === 'amount' && row.limitAmount) return t('huvela.pay.authorisations.list.limit_amount', { amount: row.limitAmount });
  if (row.limitKind === 'rate' && row.limitRate) return t('huvela.pay.authorisations.list.limit_rate', { percent: fractionToPercent(row.limitRate) });
  return t(`huvela.pay.authorisations.limits.${row.limitKind}`);
}

function payeeText(row: AuthorisationView): string {
  if (!row.basis || !BASIS_NEEDS[row.basis].payee) return '—';
  if (!row.payee?.name) return t('huvela.pay.authorisations.list.payee_missing');
  return row.payee.masked ? `${row.payee.name} · ${row.payee.masked}` : row.payee.name;
}

const active = (row: AuthorisationView) => row.state === 'active' || row.state === 'not_yet';
const pays = (row: AuthorisationView) => row.basis !== null && BASIS_NEEDS[row.basis].payee;

function act(row: AuthorisationView, next: 'revoke' | 'payee') {
  acting.value = row;
  mode.value = next;
  actionOpen.value = true;
}

const empty = computed(() => ({ icon: 'i-lucide-file-check', title: t('huvela.pay.authorisations.list.empty_title'), description: t('huvela.pay.authorisations.list.empty_description') }));
</script>

<template>
  <ImansPage
    id="huvela-pay-authorisations"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-check"
        :title="t('huvela.pay.nav.authorisations')"
        :description="t('huvela.pay.authorisations.list.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="manage"
            :label="t('huvela.pay.authorisations.form.open')"
            icon="i-lucide-plus"
            color="primary"
            @click="recordOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="authorisations"
      :empty="empty"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.pay.nav.authorisations')"
        >
          <template #table>
            <UTable
              :data="[...data]"
              :columns="columns"
              :caption="t('huvela.pay.nav.authorisations')"
            >
              <template #personName-cell="{ row }">
                {{ row.original.personName ?? '—' }}
              </template>
              <template #basis-cell="{ row }">
                <span class="font-medium text-highlighted">{{ basisText(row.original) }}</span>
                <span
                  v-if="row.original.reference"
                  class="block text-sm text-muted"
                >{{ row.original.reference }}</span>
              </template>
              <template #validity-cell="{ row }">
                {{ validity(row.original) }}
              </template>
              <template #limit-cell="{ row }">
                {{ limitText(row.original) }}
              </template>
              <template #payee-cell="{ row }">
                {{ payeeText(row.original) }}
              </template>
              <template #state-cell="{ row }">
                <UBadge
                  :label="stateText(row.original)"
                  :color="authorisationColor(row.original.state)"
                  variant="subtle"
                />
              </template>
              <template #actions-cell="{ row }">
                <div
                  v-if="active(row.original)"
                  class="flex justify-end gap-2"
                >
                  <UButton
                    v-if="pays(row.original)"
                    :label="t('huvela.pay.authorisations.payee.open')"
                    :aria-label="t('huvela.pay.authorisations.payee.open_named', { name: row.original.personName ?? '' })"
                    color="neutral"
                    variant="outline"
                    @click="act(row.original, 'payee')"
                  />
                  <UButton
                    :label="t('huvela.pay.authorisations.revoke.open')"
                    :aria-label="t('huvela.pay.authorisations.revoke.open_named', { name: row.original.personName ?? '' })"
                    color="neutral"
                    variant="outline"
                    @click="act(row.original, 'revoke')"
                  />
                </div>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <div class="flex flex-col gap-2">
              <span class="font-medium text-highlighted">{{ row.personName ?? '—' }}</span>
              <span>{{ basisText(row) }}</span>
              <span class="text-sm text-muted">{{ validity(row) }} · {{ limitText(row) }}</span>
              <span
                v-if="pays(row)"
                class="text-sm"
              >{{ payeeText(row) }}</span>
              <UBadge
                class="self-start"
                :label="stateText(row)"
                :color="authorisationColor(row.state)"
                variant="subtle"
              />
              <div
                v-if="manage && active(row)"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  v-if="pays(row)"
                  :label="t('huvela.pay.authorisations.payee.open')"
                  :aria-label="t('huvela.pay.authorisations.payee.open_named', { name: row.personName ?? '' })"
                  color="neutral"
                  variant="outline"
                  @click="act(row, 'payee')"
                />
                <UButton
                  :label="t('huvela.pay.authorisations.revoke.open')"
                  :aria-label="t('huvela.pay.authorisations.revoke.open_named', { name: row.personName ?? '' })"
                  color="neutral"
                  variant="outline"
                  @click="act(row, 'revoke')"
                />
              </div>
            </div>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <RecordAuthorisationForm
      v-model:open="recordOpen"
      @saved="authorisations.refresh()"
    />
    <AuthorisationActionForm
      v-model:open="actionOpen"
      :authorisation="acting"
      :mode="mode"
      @saved="authorisations.refresh()"
    />
  </ImansPage>
</template>
