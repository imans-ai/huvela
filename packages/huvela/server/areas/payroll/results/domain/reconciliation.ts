export interface ComparedLine {
  readonly key: string;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly amount: string | null;
  readonly currency: string | null;
  readonly processorOwned?: boolean;
}

/** Exact comparison at the import's six-place precision. */
export function decimal(value: string): bigint {
  const [whole = '0', fraction = ''] = value.replace(/^-/, '').split('.');
  const magnitude = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
  return value.startsWith('-') ? -magnitude : magnitude;
}

function differs(expected: string | null, received: string | null): boolean {
  return expected !== null && (received === null || decimal(expected) !== decimal(received));
}

type Difference<S, R> = { kind: 'missing' | 'quantity_differs' | 'amount_differs' | 'unexpected'; sent: S | null; returned: R | null };

export function reconcileLines<S extends ComparedLine, R extends ComparedLine>(sent: readonly S[], returned: readonly R[]): Difference<S, R>[] {
  const pending = new Map<string, R[]>();
  for (const line of returned) {
    const group = pending.get(line.key) ?? [];
    group.push(line);
    pending.set(line.key, group);
  }
  const out: Difference<S, R>[] = [];
  for (const line of sent) {
    const group = pending.get(line.key);
    const quantityDiffers = (other: R) => line.quantity !== null && (differs(line.quantity, other.quantity) || line.unit !== other.unit);
    const amountDiffers = (other: R) => line.amount !== null && (differs(line.amount, other.amount) || line.currency !== other.currency);
    const exact = group?.findIndex(other => !quantityDiffers(other) && !amountDiffers(other)) ?? -1;
    const other = group?.splice(Math.max(exact, 0), 1)[0];
    if (!other) out.push({ kind: 'missing', sent: line, returned: null });
    else {
      if (quantityDiffers(other)) out.push({ kind: 'quantity_differs', sent: line, returned: other });
      if (amountDiffers(other)) out.push({ kind: 'amount_differs', sent: line, returned: other });
    }
  }
  for (const group of pending.values()) {
    for (const line of group) {
      if (!line.processorOwned) out.push({ kind: 'unexpected', sent: null, returned: line });
    }
  }
  return out;
}
