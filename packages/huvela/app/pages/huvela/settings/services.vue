<script setup lang="ts">
/**
 * Services settings (`/huvela/settings/services`): the Desks that answer HR requests and the Desk
 * Services people ask them for, as tabs. Each list is a table from `@3xl` and one block per record
 * below it; a row opens its editor in a slideover; a Desk Service's row menu publishes its draft or
 * retires it, each confirmed. Other tabs hold routing (the routing gaps and each Service's rules),
 * service levels, Appointment Types and Service Bulletins.
 */
import { computed, ref } from 'vue';
import {
  AppointmentSettings, BulletinSettings, DeskForm, type DeskServiceView, DeskServiceForm, type DeskView, LevelSettings, RoutingSettings, deskServiceName, useDeskServiceCommands, useDeskServices, useDesks,
} from '../../../areas/services';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.services.nav.settings' }],
  permission: 'huvela.services.configure',
});

const { t, locale } = useI18n();
const toast = useToast();
const confirm = useImansConfirm();
const route = useRoute();
const router = useRouter();
const tab = computed<string>({
  get: () => (['services', 'routing', 'levels', 'appointments', 'bulletins'].find(item => item === route.query.tab) ?? 'desks'),
  set: value => router.replace({ query: { ...route.query, tab: value === 'desks' ? undefined : value } }),
});
const tabs = computed(() => [
  { value: 'desks', label: t('huvela.services.desk.settings.tabs.desks') },
  { value: 'services', label: t('huvela.services.desk.settings.tabs.services') },
  { value: 'routing', label: t('huvela.services.worklist.routing.tab') },
  { value: 'levels', label: t('huvela.services.levels.title') },
  { value: 'appointments', label: t('huvela.services.appointments.types') },
  { value: 'bulletins', label: t('huvela.services.team.bulletin.title') },
]);

const desks = useDesks();
const services = useDeskServices();
const deskOpen = ref(false);
const deskEditing = ref<DeskView | null>(null);
const serviceOpen = ref(false);
const serviceEditing = ref<DeskServiceView | null>(null);
const acting = ref('');
const commands = useDeskServiceCommands(acting);

const deskColumns = computed(() => [
  { accessorKey: 'name', header: t('huvela.services.desk.settings.desks.columns.name') },
  { accessorKey: 'profiles', header: t('huvela.services.desk.settings.desks.columns.profiles') },
  { accessorKey: 'members', header: t('huvela.services.desk.settings.desks.columns.members') },
  { accessorKey: 'leads', header: t('huvela.services.desk.settings.desks.columns.leads') },
]);
const serviceColumns = computed(() => [
  { accessorKey: 'name', header: t('huvela.services.desk.settings.services.columns.name') },
  { accessorKey: 'desk', header: t('huvela.services.desk.settings.services.columns.desk') },
  { accessorKey: 'state', header: t('huvela.services.desk.settings.services.columns.state') },
  { accessorKey: 'version', header: t('huvela.services.desk.settings.services.columns.version') },
  { id: 'actions', header: '' },
]);

const deskName = (key: string | null) => desks.data?.items.find(desk => desk.key === key)?.name ?? '—';
const members = (desk: DeskView) => (desk.members === null
  ? t('huvela.services.desk.settings.desks.every_holder')
  : desk.members.length === 0
    ? t('huvela.services.desk.settings.desks.nobody_named')
    : t('huvela.services.desk.settings.desks.members_count', { count: desk.members.length }, desk.members.length));
const serviceName = (service: DeskServiceView) => deskServiceName(service.labels, locale.value, t);

function editDesk(desk: DeskView | null) {
  deskEditing.value = desk;
  deskOpen.value = true;
}

function editService(service: DeskServiceView | null) {
  serviceEditing.value = service;
  serviceOpen.value = true;
}

async function publish(service: DeskServiceView) {
  const accepted = await confirm({
    title: t('huvela.services.desk.settings.services.publish_title', { name: serviceName(service) }),
    description: t('huvela.services.desk.settings.services.publish_description'),
    confirmLabel: t('huvela.services.desk.settings.services.publish'),
  });
  if (!accepted) return;
  acting.value = service.key;
  const done = await commands.publish.run({}, { expectedVersion: service.version });
  if (!done) {
    toast.add({ title: commands.publish.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.services.desk.settings.services.published'), color: 'success', icon: 'i-lucide-check' });
  await services.refresh();
}

async function retire(service: DeskServiceView) {
  const accepted = await confirm({
    title: t('huvela.services.desk.settings.services.retire_title', { name: serviceName(service) }),
    description: t('huvela.services.desk.settings.services.retire_description'),
    confirmLabel: t('huvela.services.desk.settings.services.retire'),
    destructive: true,
  });
  if (!accepted) return;
  acting.value = service.key;
  const done = await commands.retire.run({ reason: t('huvela.services.desk.settings.services.retire_reason') }, { expectedVersion: service.version });
  if (!done) {
    toast.add({ title: commands.retire.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.services.desk.settings.services.retired'), color: 'success', icon: 'i-lucide-check' });
  await services.refresh();
}

const menu = (service: DeskServiceView) => [[
  ...(service.draft ? [{ label: t('huvela.services.desk.settings.services.publish'), icon: 'i-lucide-upload', onSelect: () => publish(service) }] : []),
  ...(service.retirable && service.state !== 'retired' ? [{ label: t('huvela.services.desk.settings.services.retire'), icon: 'i-lucide-archive', onSelect: () => retire(service) }] : []),
]];
</script>

<template>
  <ImansPage
    id="huvela-settings-services"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-life-buoy"
        :title="t('huvela.services.desk.settings.title')"
        :description="t('huvela.services.desk.settings.description')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
        <UTabs
          v-model="tab"
          :items="tabs"
          :content="false"
        />
        <UButton
          v-if="tab === 'desks'"
          icon="i-lucide-plus"
          :label="t('huvela.services.desk.settings.desks.add')"
          @click="editDesk(null)"
        />
        <UButton
          v-else-if="tab === 'services'"
          icon="i-lucide-plus"
          :label="t('huvela.services.desk.settings.services.add')"
          @click="editService(null)"
        />
      </div>
      <HuvelaRegion
        v-if="tab === 'desks'"
        :query="desks"
        :empty="{ icon: 'i-lucide-headset', title: t('huvela.services.desk.settings.desks.empty.title'), description: t('huvela.services.desk.settings.desks.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.services.desk.settings.tabs.desks')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="deskColumns"
                :caption="t('huvela.services.desk.settings.tabs.desks')"
              >
                <template #name-cell="{ row }">
                  <button
                    type="button"
                    class="flex items-center gap-2 font-medium text-highlighted hover:underline"
                    @click="editDesk(row.original)"
                  >
                    {{ row.original.name }}
                    <UBadge
                      v-if="row.original.fallback"
                      color="neutral"
                      variant="outline"
                      :label="t('huvela.services.desk.settings.desks.fallback')"
                    />
                  </button>
                </template>
                <template #profiles-cell="{ row }">
                  {{ row.original.profiles.join(', ') }}
                </template>
                <template #members-cell="{ row }">
                  {{ members(row.original) }}
                </template>
                <template #leads-cell="{ row }">
                  {{ row.original.leads.map(lead => lead.name).join(', ') || '—' }}
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <button
                type="button"
                class="flex min-h-16 w-full flex-col gap-1 py-3 text-start"
                @click="editDesk(row)"
              >
                <span class="font-medium text-highlighted">{{ row.name }}</span>
                <span class="text-sm text-muted">{{ row.profiles.join(', ') }} · {{ members(row) }}</span>
              </button>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <RoutingSettings v-else-if="tab === 'routing'" />
      <BulletinSettings v-else-if="tab === 'bulletins'" />
      <LevelSettings
        v-else-if="tab === 'levels'"
        :desks="desks.data?.items ?? []"
      />
      <AppointmentSettings
        v-else-if="tab === 'appointments'"
        :desks="desks.data?.items ?? []"
      />
      <HuvelaRegion
        v-else
        :query="services"
        :empty="{ icon: 'i-lucide-life-buoy', title: t('huvela.services.desk.settings.services.empty.title'), description: t('huvela.services.desk.settings.services.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.services.desk.settings.tabs.services')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="serviceColumns"
                :caption="t('huvela.services.desk.settings.tabs.services')"
              >
                <template #name-cell="{ row }">
                  <button
                    type="button"
                    class="font-medium text-highlighted hover:underline"
                    @click="editService(row.original)"
                  >
                    {{ serviceName(row.original) }}
                  </button>
                </template>
                <template #desk-cell="{ row }">
                  {{ deskName(row.original.deskKey) }}
                </template>
                <template #state-cell="{ row }">
                  <span class="flex flex-wrap gap-1">
                    <UBadge
                      :color="row.original.state === 'published' ? 'success' : 'neutral'"
                      variant="subtle"
                      :label="t(`huvela.services.desk.settings.services.states.${row.original.state}`)"
                    />
                    <UBadge
                      v-if="row.original.draft && row.original.state === 'published'"
                      color="warning"
                      variant="outline"
                      :label="t('huvela.services.desk.settings.services.pending_draft')"
                    />
                  </span>
                </template>
                <template #version-cell="{ row }">
                  {{ row.original.current ? t('huvela.services.desk.settings.services.version', { number: row.original.current.number }) : t('huvela.services.desk.settings.services.never') }}
                </template>
                <template #actions-cell="{ row }">
                  <UDropdownMenu
                    v-if="menu(row.original)[0]!.length > 0"
                    :items="menu(row.original)"
                  >
                    <ImansIconButton
                      icon="i-lucide-ellipsis-vertical"
                      :label="t('huvela.services.desk.settings.services.actions', { name: serviceName(row.original) })"
                      variant="ghost"
                    />
                  </UDropdownMenu>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex min-h-16 items-center gap-3 py-3">
                <button
                  type="button"
                  class="flex min-w-0 flex-1 flex-col gap-1 text-start"
                  @click="editService(row)"
                >
                  <span class="font-medium text-highlighted">{{ serviceName(row) }}</span>
                  <span class="text-sm text-muted">
                    {{ deskName(row.deskKey) }} · {{ t(`huvela.services.desk.settings.services.states.${row.state}`) }}
                  </span>
                </button>
                <UDropdownMenu
                  v-if="menu(row)[0]!.length > 0"
                  :items="menu(row)"
                >
                  <ImansIconButton
                    icon="i-lucide-ellipsis-vertical"
                    :label="t('huvela.services.desk.settings.services.actions', { name: serviceName(row) })"
                    variant="ghost"
                  />
                </UDropdownMenu>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
    </div>
    <DeskForm
      v-model:open="deskOpen"
      :desk="deskEditing"
      @saved="desks.refresh()"
    />
    <DeskServiceForm
      v-model:open="serviceOpen"
      :service="serviceEditing"
      :desks="desks.data?.items ?? []"
      @saved="services.refresh()"
    />
  </ImansPage>
</template>
