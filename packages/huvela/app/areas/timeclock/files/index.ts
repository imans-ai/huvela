/**
 * Operation group `files` of the `timeclock` area, client side: the raw marks export (not an AFD),
 * the raw files of external Recorders and their import, acquisition completeness and the
 * attribution inbox, re-exported by the area's client entry. Never imports `server/`.
 */
export {
  useAcquisition, useAttributePunch, useAttributionInbox, useFileImport, useRawMarksExport, useSourceFileDownload, useSourceFiles,
} from './queries';
export type {
  AcquisitionDay, AcquisitionState, AcquisitionView, AttributionInbox, AttributionInboxItem, AttributionResult, FileImportState, ImportReceipt, RawFile,
  RecorderAcquisition, SourceFileView,
} from './queries';
export { default as AcquisitionStrip } from './AcquisitionStrip.vue';
export { default as AttributeForm } from './AttributeForm.vue';
export { default as FileImportForm } from './FileImportForm.vue';
