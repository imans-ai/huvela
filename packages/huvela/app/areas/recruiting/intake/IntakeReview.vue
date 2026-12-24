<script setup lang="ts">
import { ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface IntakeRow { id: string; openingId: string | null; name?: string | null; channel: string; state: string; version: number }
interface IntakeDetail extends IntakeRow {
  email?: string | null;
  phone?: string | null;
  note?: string | null;
  duplicates?: { candidates: { personId: string; everydayName: string }[]; unreachableMatch: boolean } | null;
}
const key = 'huvela.recruiting.intake';
const base = '/api/huvela/ui/recruiting/intake';
const { t } = useI18n();
const id = ref<string | null>(null);
const personId = ref<string | undefined>();
const openingId = ref<string | undefined>();
const reviewed = ref(false);
const queue = useHuvelaQuery<IntakeRow[]>(base, { isEmpty: rows => rows.length === 0 });
const openings = useHuvelaQuery<{ id: string; title: string; confidential: boolean }[]>('/api/huvela/ui/recruiting/openings?state=open');
const detail = useHuvelaQuery<IntakeDetail>(() => id.value ? `${base}/${id.value}` : '');
const command = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', () => `${base}/${id.value ?? ''}`);

function show(row: IntakeRow) {
  id.value = row.id;
  personId.value = undefined;
  openingId.value = row.openingId ?? undefined;
  reviewed.value = false;
}

async function act(row: IntakeRow, action: 'confirm' | 'discard' | 'resolve') {
  if (!await command.run({ id: row.id, action, version: row.version, personId: personId.value, openingId: openingId.value, duplicatesReviewed: reviewed.value })) return;
  if (action === 'confirm') await detail.refresh();
  else id.value = null;
  await queue.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="queue"
    :empty="{ icon: 'i-lucide-inbox', title: t(`${key}.empty`) }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="row in data"
          :key="row.id"
          class="flex min-h-16 items-center gap-3"
        >
          <UButton
            variant="link"
            :label="row.name ?? t(`${key}.withheld`)"
            @click="show(row)"
          />
          <UBadge :label="t(`${key}.states.${row.state}`)" />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <HuvelaRegion
    v-if="id"
    :query="detail"
  >
    <template #default="{ data }">
      <section class="flex flex-col gap-3">
        <h2>{{ data.name ?? t(`${key}.withheld`) }}</h2>
        <p v-if="data.email">
          {{ data.email }}
        </p>
        <p v-if="data.phone">
          {{ data.phone }}
        </p>
        <p v-if="data.note">
          {{ data.note }}
        </p>
        <template v-if="data.state === 'confirmed' && data.name">
          <UFormField
            v-if="!data.openingId"
            :label="t(`${key}.sheet.opening_number`)"
          >
            <USelect
              v-model="openingId"
              :items="(openings.data ?? []).filter((row) => !row.confidential).map((row) => ({ value: row.id, label: row.title }))"
            />
          </UFormField>
          <UFormField
            v-if="data.duplicates?.candidates.length"
            :label="t(`${key}.select_match`)"
          >
            <USelect
              v-model="personId"
              :items="data.duplicates.candidates.map((match) => ({ value: match.personId, label: match.everydayName }))"
            />
          </UFormField>
          <UCheckbox
            v-model="reviewed"
            :label="t(`${key}.reviewed`)"
          />
        </template>
        <div class="flex flex-wrap gap-3">
          <UButton
            v-if="data.state === 'received' && data.name"
            :loading="command.pending"
            :label="t(`${key}.confirm`)"
            @click="act(data, 'confirm')"
          />
          <UButton
            v-if="data.state === 'confirmed' && data.name"
            :disabled="!openingId || !(personId || reviewed)"
            :loading="command.pending"
            :label="t(`${key}.resolve`)"
            @click="act(data, 'resolve')"
          />
          <UButton
            variant="outline"
            :loading="command.pending"
            :label="t(`${key}.discard`)"
            @click="act(data, 'discard')"
          />
        </div>
        <ImansFormError
          v-if="command.message"
          :message="command.message"
        />
      </section>
    </template>
  </HuvelaRegion>
</template>
