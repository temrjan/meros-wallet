/**
 * txDirection — each bridge direction maps to its label and preposition;
 * `self` and any unexpected string read as the neutral "Transaction … with".
 */

import { describeDirection } from '../txDirection';

describe('describeDirection', () => {
  it.each([
    ['sent', 'sent', 'Sent', 'to'],
    ['received', 'received', 'Received', 'from'],
    ['self', 'self', 'Transaction', 'with'],
  ])('maps %s to %s / "%s" / "%s"', (raw, direction, label, preposition) => {
    expect(describeDirection(raw)).toEqual({ direction, label, preposition });
  });

  it('reads an unknown direction as a neutral transaction, never as sent or received', () => {
    expect(describeDirection('')).toEqual({
      direction: 'self',
      label: 'Transaction',
      preposition: 'with',
    });
  });
});
