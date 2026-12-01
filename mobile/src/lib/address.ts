/**
 * Display helpers for wallet addresses.
 */

/** `0x1234…5678` for a long address; a string of 12 characters or less is kept. */
export function truncateAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
