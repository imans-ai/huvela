import type { OperationContext } from '../../../kernel/http';

type ProtectiveTypeHint = (ctx: OperationContext, input: { code: string; name: string }) => Promise<boolean>;
let hint: ProtectiveTypeHint | undefined;

export function registerProtectiveTypeHint(check: ProtectiveTypeHint): void {
  hint = check;
}

export async function isNamedProtectiveType(ctx: OperationContext, input: { code: string; name: string }): Promise<boolean> {
  return (await hint?.(ctx, input)) ?? false;
}
