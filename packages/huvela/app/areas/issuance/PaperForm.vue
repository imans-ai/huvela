<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { api, copy, type Printout } from './model';
import StatementView from './StatementView.vue';

const props = defineProps<{ issuanceId: string }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const { t, d, locale } = useI18n();
type Outcome = 'signed' | 'refused' | 'unable';
type Upload = { name: string; content: string };
const outcome = ref<Outcome>('signed');
const note = ref('');
const file = ref<Upload>();
const uploadError = ref(false);
const query = useHuvelaQuery<Printout>(`${api}/printout`, { query: () => ({ issuanceId: props.issuanceId, locale: locale.value }) });
const command = useHuvelaCommand<{ requestId: string; outcome: Outcome; note?: string; locale: string; signedDocument?: { file: Upload } }, { version: number }>('POST', `${api}/on-behalf`);

function pickFile(event: Event) {
  const selected = (event.target as HTMLInputElement).files?.[0];
  file.value = undefined;
  uploadError.value = Boolean(selected && selected.size > 5_000_000);
  if (!selected || uploadError.value) return;
  const reader = new FileReader();
  reader.onload = () => {
    const content = typeof reader.result === 'string' ? reader.result.split(',')[1] : undefined;
    if (content) file.value = { name: selected.name, content };
  };
  reader.onerror = () => {
    uploadError.value = true;
  };
  reader.readAsDataURL(selected);
}

function print(data: Printout) {
  const popup = window.open('', '_blank', 'popup');
  if (!popup) return;
  popup.opener = null;
  const doc = popup.document;
  doc.title = t(`${copy}.paper.title`);
  const add = (tag: 'h1' | 'h2' | 'p' | 'pre', text: string) => {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (tag === 'pre') node.style.whiteSpace = 'pre-wrap';
    doc.body.append(node);
  };
  add('h1', doc.title);
  add('p', data.workerName ?? t(`${copy}.pending.hidden`));
  add('p', `${data.place} · ${d(new Date(data.performedAt))}`);
  add('p', t(`${copy}.paper.reference`, { id: data.id, version: data.version }));
  for (const line of data.lines) add('p', `${line.quantity} × ${line.label}${line.size ? ` (${line.size})` : ''} · ${t(`${copy}.state.${line.state}`)}`);
  for (const item of data.statements) {
    add('h2', item.request.title ?? t(`${copy}.received.statement`));
    add('p', item.statement);
    if (item.content.kind === 'html') {
      const template = document.createElement('template');
      template.innerHTML = item.content.html;
      const paragraphs = template.content.querySelectorAll('h1, h2, h3, p, li');
      add('pre', paragraphs.length ? Array.from(paragraphs, p => p.textContent ?? '').join('\n') : template.content.textContent ?? '');
    }
    else add('p', t(`${copy}.paper.attachment`, { name: item.content.fileName }));
  }
  add('p', t(`${copy}.paper.signature`));
  popup.print();
}

async function submit() {
  if (!query.data || (outcome.value === 'signed' ? !file.value : !note.value.trim())) return;
  const result = await command.run({ requestId: props.issuanceId, outcome: outcome.value, note: note.value.trim() || undefined, locale: locale.value, signedDocument: file.value ? { file: file.value } : undefined }, { expectedVersion: query.data.version });
  if (result) {
    emit('saved');
    emit('close');
  }
}
</script>

<template>
  <ImansFormSlideover
    :open="true"
    :title="t(`${copy}.paper.title`)"
    form-id="issuance-paper"
    :submit-label="t(`${copy}.paper.save`)"
    :loading="command.pending"
    @update:open="!$event && emit('close')"
  >
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <form
          id="issuance-paper"
          class="flex flex-col gap-4"
          @submit.prevent="submit"
        >
          <p>{{ t(`${copy}.paper.intro`) }}</p>
          <p class="font-medium">
            {{ data.workerName ?? t(`${copy}.pending.hidden`) }} · {{ data.place }}
          </p>
          <p class="break-all text-sm text-muted">
            {{ t(`${copy}.paper.reference`, { id: data.id, version: data.version }) }}
          </p>
          <ul class="flex flex-col gap-2">
            <li
              v-for="line in data.lines"
              :key="line.id"
            >
              {{ line.quantity }} × {{ line.label }} <UBadge
                color="neutral"
                variant="subtle"
              >
                {{ t(`${copy}.state.${line.state}`) }}
              </UBadge>
            </li>
          </ul>
          <details
            v-for="item in data.statements"
            :key="item.request.id"
            class="rounded-lg border border-default p-3"
          >
            <summary class="cursor-pointer font-medium">
              {{ item.request.title ?? t(`${copy}.received.statement`) }}
            </summary>
            <div class="pt-3">
              <StatementView :item="item" />
            </div>
          </details>
          <UButton
            type="button"
            variant="outline"
            icon="i-lucide-printer"
            class="self-start"
            @click="print(data)"
          >
            {{ t(`${copy}.paper.print`) }}
          </UButton>
          <ImansFormError
            v-if="command.message"
            :message="command.message"
          />
          <UFormField
            :label="t(`${copy}.paper.outcome`)"
            required
          >
            <USelect
              v-model="outcome"
              :items="(['signed', 'refused', 'unable'] as const).map(value => ({ value, label: t(`${copy}.state.${value}`) }))"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="outcome === 'signed'"
            :label="t(`${copy}.paper.scan`)"
            :error="uploadError ? t(`${copy}.paper.invalid_file`) : undefined"
            required
          >
            <UInput
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              class="w-full"
              required
              @change="pickFile"
            />
          </UFormField>
          <UFormField
            v-else
            :label="t(`${copy}.paper.note`)"
            required
          >
            <UTextarea
              v-model="note"
              maxlength="1000"
              class="w-full"
              required
            />
          </UFormField>
        </form>
      </template>
    </HuvelaRegion>
  </ImansFormSlideover>
</template>
