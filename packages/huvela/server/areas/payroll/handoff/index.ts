/**
 * Operation group `handoff` of the `payroll` area, server side: the Hand-off Package (identity
 * fixed at approval, rendered as Due Work into a file the area keeps), its download, dispatch and
 * refusal. Re-exported by the area's entry point.
 */
export { recordDispatch, recordRefusal, runPackages } from './dispatch';
export type { RecordDispatchInput, RunPackagesView } from './dispatch';
export { PACKAGE_SCHEMA_VERSION, packageFile, renderPackage, renderPackageWork } from './package';
export type { PackageView } from './package';
export { changesBetween, packageIdentity } from './domain/changes';
export type { PackageChange } from './domain/changes';
export { DISPATCH_CHANNELS } from './schema';
export * as payrollHandoffInputs from './inputs';
