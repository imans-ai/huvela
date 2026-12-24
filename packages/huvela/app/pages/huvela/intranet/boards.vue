<script setup lang="ts">
import { reactive, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.boards' }],
  permission: 'huvela.intranet.boards_manage',
});

const { t } = useI18n();
interface Appointment { id: string; personName: string | null; startsOn: string; endsOn: string | null; version: number }
interface Board { id: string; name: string; bodyKind: string; appointments: Appointment[] }

const base = '/api/huvela/ui/intranet';
const boards = useHuvelaQuery<{ items: Board[] }>(`${base}/boards`);
const create = useHuvelaCommand<{ name: string; bodyKind: string; legalEntityId: string; establishmentId: string | null }, { id: string }>('POST', `${base}/boards`);
const appoint = useHuvelaCommand<{ spaceId: string; personId: string; startsOn: string; sourceDocument: string }, { id: string }>('POST', `${base}/appointments`);
const end = useHuvelaCommand<{ id: string; endsOn: string }, { id: string }>('PATCH', `${base}/appointments`);
const form = ref<'create' | 'appoint' | 'end' | null>(null);
const boardId = ref('');
const current = ref<Appointment | null>(null);
const state = reactive({ name: '', bodyKind: 'workers_representation', legalEntityId: '', establishmentId: '', personId: '', startsOn: '', sourceDocument: '', endsOn: '' });
const kinds = ['workers_representation', 'category_union', 'cipa', 'employee_commission', 'union_delegate'].map(value => ({ value, label: t(`huvela.intranet.boards.kinds.${value}`) }));

async function submit() {
  let saved: { id: string } | undefined;
  if (form.value === 'create') saved = await create.run({ name: state.name, bodyKind: state.bodyKind, legalEntityId: state.legalEntityId, establishmentId: state.establishmentId || null });
  if (form.value === 'appoint') saved = await appoint.run({ spaceId: boardId.value, personId: state.personId, startsOn: state.startsOn, sourceDocument: state.sourceDocument });
  if (form.value === 'end' && current.value) saved = await end.run({ id: current.value.id, endsOn: state.endsOn }, { expectedVersion: current.value.version });
  if (saved) {
    form.value = null;
    await boards.refresh();
  }
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-boards"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-megaphone"
        :title="t('huvela.intranet.boards.title')"
        :description="t('huvela.intranet.boards.privacy')"
      />
    </template>
    <div class="flex flex-col gap-5">
      <UButton
        class="self-start"
        icon="i-lucide-plus"
        :label="t('huvela.intranet.boards.create')"
        @click="form = 'create'"
      />
      <form
        v-if="form"
        class="flex max-w-xl flex-col gap-4"
        @submit.prevent="submit"
      >
        <template v-if="form === 'create'">
          <UFormField :label="t('huvela.intranet.boards.name')">
            <UInput
              v-model="state.name"
              required
            />
          </UFormField>
          <UFormField :label="t('huvela.intranet.boards.body')">
            <USelect
              v-model="state.bodyKind"
              :items="kinds"
            />
          </UFormField>
          <UFormField :label="t('huvela.intranet.boards.entity')">
            <UInput
              v-model="state.legalEntityId"
              required
            />
          </UFormField>
          <UFormField :label="t('huvela.intranet.boards.establishment')">
            <UInput v-model="state.establishmentId" />
          </UFormField>
        </template>
        <template v-else-if="form === 'appoint'">
          <UFormField :label="t('huvela.intranet.boards.person')">
            <UInput
              v-model="state.personId"
              required
            />
          </UFormField>
          <UFormField :label="t('huvela.intranet.boards.starts')">
            <UInput
              v-model="state.startsOn"
              type="date"
              required
            />
          </UFormField>
          <UFormField :label="t('huvela.intranet.boards.source')">
            <UInput
              v-model="state.sourceDocument"
              required
            />
          </UFormField>
        </template>
        <UFormField
          v-else
          :label="t('huvela.intranet.boards.ends')"
        >
          <UInput
            v-model="state.endsOn"
            type="date"
            required
          />
        </UFormField>
        <ImansFormError
          v-if="create.message || appoint.message || end.message"
          :message="create.message || appoint.message || end.message || ''"
        />
        <div class="flex flex-wrap gap-2">
          <UButton
            type="submit"
            :loading="create.pending || appoint.pending || end.pending"
            :label="t('huvela.intranet.boards.save')"
          />
          <UButton
            color="neutral"
            variant="outline"
            :label="t('huvela.intranet.boards.cancel')"
            @click="form = null"
          />
        </div>
      </form>
      <HuvelaRegion :query="boards">
        <template #default="{ data }">
          <p
            v-if="!data.items.length"
            class="text-sm text-muted"
          >
            {{ t('huvela.intranet.boards.empty') }}
          </p>
          <section
            v-for="board in data.items"
            :key="board.id"
            class="flex flex-col gap-3"
            :aria-label="board.name"
          >
            <ImansSectionHeader
              :title="board.name"
              :description="t(`huvela.intranet.boards.kinds.${board.bodyKind}`)"
            />
            <div class="flex flex-wrap gap-2">
              <UButton
                color="neutral"
                variant="outline"
                :to="`/huvela/spaces/${board.id}`"
                :label="t('huvela.intranet.boards.open')"
              />
              <UButton
                color="neutral"
                variant="outline"
                :label="t('huvela.intranet.boards.appoint')"
                @click="boardId = board.id; form = 'appoint'"
              />
            </div>
            <ul class="divide-y divide-default">
              <li
                v-for="entry in board.appointments"
                :key="entry.id"
                class="flex min-h-16 flex-wrap items-center gap-3 py-2"
              >
                <span>{{ entry.personName ?? t('huvela.people.management.unknown_person') }} · {{ entry.startsOn }}<template v-if="entry.endsOn"> — {{ entry.endsOn }}</template></span>
                <UButton
                  v-if="!entry.endsOn"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.intranet.boards.end')"
                  @click="current = entry; form = 'end'"
                />
              </li>
            </ul>
          </section>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
