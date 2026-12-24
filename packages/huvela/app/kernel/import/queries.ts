/**
 * The import module's composables: its reads, its commands and the two downloads (templates and
 * row results). Exported by the module's client entry (`./index.ts`); the components of this folder
 * import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n, useToast } from '#imports';
import {
  type HuvelaCommand, type HuvelaQuery, type ListFilterSpec, type ListPage, type ListReadState, useHuvelaCommand, useHuvelaList, useHuvelaQuery, useScreensFetch,
} from '../screens';
import {
  type Preview, type PreviewFilter, type PreviewRow, type RowAction, type RowIssue, type RunSummary, type RunView, type SheetTemplate, issueKey,
  resultsCsv, templateCsv,
} from './forms';

const BASE = '/api/huvela/ui/import';

/** The filters of the runs list: states, modes, sheets fed and the day started; the search matches file names. */
export const RUN_FILTERS = {
  state: { kind: 'values' },
  mode: { kind: 'values' },
  sheet: { kind: 'values' },
  period: { kind: 'period' },
} as const satisfies ListFilterSpec;

/** One page of the Organization's Import Runs for its list state, newest first. */
export function useImportRuns(list: ListReadState): HuvelaQuery<ListPage<RunSummary>> {
  return useHuvelaList<ListPage<RunSummary>>(`${BASE}/runs`, list);
}

/** One Import Run. */
export function useImportRun(id: MaybeRefOrGetter<string>): HuvelaQuery<RunView> {
  return useHuvelaQuery<RunView>(() => `${BASE}/runs/${toValue(id)}`);
}

/** The sheets the Organization may import, with their columns. */
export function useImportSheets(): HuvelaQuery<readonly SheetTemplate[]> {
  return useHuvelaQuery<readonly SheetTemplate[]>(`${BASE}/sheets`, { isEmpty: sheets => sheets.length === 0 });
}

/** What page of staged rows to read: the sheet, the filter, the cursor and, optionally, one issue code. */
export interface PreviewPage {
  readonly sheet: string | null;
  readonly filter: PreviewFilter;
  readonly cursor: number | null;
  readonly issue?: string | null;
}

/** One page of a run's staged rows of a sheet; values are already projected by the viewer's access. */
export function useImportPreview(id: MaybeRefOrGetter<string>, page: MaybeRefOrGetter<PreviewPage>): HuvelaQuery<Preview> {
  return useHuvelaQuery<Preview>(() => `${BASE}/runs/${toValue(id)}/preview`, {
    query: () => {
      const value = toValue(page);
      return { sheet: value.sheet ?? undefined, filter: value.filter, cursor: value.cursor ?? undefined, issue: value.issue ?? undefined, limit: 50 };
    },
    isEmpty: preview => preview.rows.length === 0,
  });
}

export interface StartRunBody {
  readonly files: readonly { readonly name: string; readonly content: string }[];
  readonly mode: string;
  readonly cutoverDate: string;
  readonly labels: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export function useStartRun(): HuvelaCommand<StartRunBody, RunView> {
  return useHuvelaCommand<StartRunBody, RunView>('POST', `${BASE}/runs`);
}

export interface MappingBody {
  readonly files: readonly { readonly sheet: string | null; readonly columns: readonly (string | null)[] }[];
}

export function useMapColumns(id: MaybeRefOrGetter<string>): HuvelaCommand<MappingBody, RunView> {
  return useHuvelaCommand<MappingBody, RunView>('POST', () => `${BASE}/runs/${toValue(id)}/mapping`);
}

/** Validate, commit or revert a run; send the version last read. */
export function useRunAction(id: MaybeRefOrGetter<string>, action: 'validate' | 'commit' | 'revert'): HuvelaCommand<Record<string, never>, RunView> {
  return useHuvelaCommand<Record<string, never>, RunView>('POST', () => `${BASE}/runs/${toValue(id)}/${action}`);
}

/** Saves text as a CSV file in the browser (the link joins the page for the click, as some browsers need). */
function saveCsv(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The localised header of each sheet's columns, which the server uses to map a file by header. */
export function useHeaderLabels() {
  const { t } = useI18n();
  return (sheets: readonly SheetTemplate[]) => Object.fromEntries(sheets.map(sheet => [
    sheet.code,
    Object.fromEntries(sheet.columns.map(column => [column.code, t(column.headerKey)])),
  ]));
}

/** Downloads a sheet's template: localised headers with the stable codes. */
export function useTemplateDownload() {
  const { t } = useI18n();
  const toast = useToast();
  return (sheet: SheetTemplate) => {
    const name = `${sheet.code}.csv`;
    saveCsv(name, templateCsv(sheet, key => t(key)));
    toast.add({ title: t('huvela.import.list.template_downloaded', { name }), color: 'success', icon: 'i-lucide-check' });
  };
}

/**
 * Downloads, per sheet, the rows with issues and what the issues say, for the user to fix their
 * file. Cells come from the preview, so a column the viewer may not read stays empty.
 */
export function useResultsDownload(id: MaybeRefOrGetter<string>) {
  const { t } = useI18n();
  const fetcher = useScreensFetch();
  const pending = ref(false);

  const page = async (sheet: string, cursor: number | null) =>
    await fetcher(`${BASE}/runs/${toValue(id)}/preview`, { query: { sheet, filter: 'issues', limit: 200, cursor: cursor ?? undefined } }) as Preview;

  async function rowsOf(sheet: string): Promise<{ preview: Preview; rows: PreviewRow[] }> {
    let preview = await page(sheet, null);
    const rows: PreviewRow[] = [...preview.rows];
    while (preview.nextCursor !== null) {
      preview = await page(sheet, preview.nextCursor);
      rows.push(...preview.rows);
    }
    return { preview, rows };
  }

  async function run(sheets: readonly { code: string }[]): Promise<void> {
    pending.value = true;
    try {
      for (const sheet of sheets) {
        const { preview, rows } = await rowsOf(sheet.code);
        const columns = preview.sheets.find(item => item.code === sheet.code)?.columns ?? [];
        if (rows.length === 0) continue;
        saveCsv(`${sheet.code}-results.csv`, resultsCsv({
          columns,
          rows,
          header: key => t(key),
          labels: { line: t('huvela.import.preview.line'), action: t('huvela.import.preview.action'), issues: t('huvela.import.preview.issues') },
          action: (action: RowAction) => t(`huvela.import.actions.${action}`),
          issue: (issue: RowIssue) => `${issue.column ? `${issue.column}: ` : ''}${t(issueKey(issue), { ...issue.params })}`,
        }));
      }
    }
    finally {
      pending.value = false;
    }
  }

  return {
    get pending() {
      return pending.value;
    },
    run,
  };
}
