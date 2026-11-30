/**
 * Display words for the direction of a history entry.
 *
 * The bridge record carries `direction` as a string computed Rust-side
 * (`"sent" | "received" | "self"`). `self` covers self-transfers and
 * batches; it reads as a neutral "Transaction … with". A string outside
 * the three known values gets the same neutral words rather than a wrong
 * "Sent" or "Received".
 */

export type TxDirection = 'sent' | 'received' | 'self';

export interface DirectionDescriptor {
  readonly direction: TxDirection;
  readonly label: 'Sent' | 'Received' | 'Transaction';
  readonly preposition: 'to' | 'from' | 'with';
}

export function describeDirection(raw: string): DirectionDescriptor {
  switch (raw) {
    case 'sent':
      return { direction: 'sent', label: 'Sent', preposition: 'to' };
    case 'received':
      return { direction: 'received', label: 'Received', preposition: 'from' };
    default:
      return { direction: 'self', label: 'Transaction', preposition: 'with' };
  }
}
