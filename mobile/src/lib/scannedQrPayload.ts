/**
 * What a scanned QR code (or a pasted link) means for the wallet.
 *
 * The input is untrusted: a camera frame or the clipboard can hold any text
 * of any length. Only a recipient address is ever taken from it:
 *
 * - a bare `0x` + 40 hex address;
 * - an EIP-681 `ethereum:` link to a plain address, optionally `pay-`
 *   prefixed and with an `@chainId`. The scheme is case-insensitive.
 *
 * Everything else in the link is dropped and never returned: the amount,
 * gas and any other query parameter. A path after the address
 * (`ethereum:0xToken/transfer?address=…`) makes the link a call to a token
 * contract, and its address is that contract, not the recipient — such links
 * are refused as a whole. `wc:` links (WalletConnect) are recognised only to
 * be refused with their own message.
 *
 * The chain id is reported, not applied: the send form keeps its own
 * network and only tells the owner when the code names another one.
 *
 * Mixed-case addresses are passed through as written, and their EIP-55
 * checksum is not checked here: they go into the same recipient field as
 * typed text and meet the same check there (`checkAddress`), where a
 * checksum that does not match shows a hint and keeps Review disabled.
 */

/**
 * Longest input that is parsed at all. The longest useful link is about 140
 * characters (`ethereum:pay-` + address + `@` + a 78-digit uint256 chain id),
 * and EIP-681 query parameters such as `value` and `gas` add up to ~80 each;
 * 512 leaves room for several of them. Anything longer is refused before any
 * pattern runs, so a pasted megabyte costs one length check.
 */
export const MAX_SCANNED_PAYLOAD_LENGTH = 512;

export type ScannedQrPayload =
  | { kind: 'address'; address: string; qrChainId?: bigint }
  | { kind: 'unsupported_wc' }
  | { kind: 'invalid' };

const BARE_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const SCHEME = 'ethereum:';
// After the scheme: optional `pay-`, the address, optional `@chainId`, then
// either the end or a query. A `/` right after the address (or the chain id)
// matches nothing here, which is what refuses `/transfer` and any other path.
const LINK_BODY = /^(?:pay-)?(0x[0-9a-fA-F]{40})(?:@(\d+))?(?:\?.*)?$/;
const WALLETCONNECT = /^wc:/i;

export function parseScannedQrPayload(raw: string): ScannedQrPayload {
  if (typeof raw !== 'string' || raw.length > MAX_SCANNED_PAYLOAD_LENGTH) {
    return { kind: 'invalid' };
  }
  const text = raw.trim();
  if (BARE_ADDRESS.test(text)) return { kind: 'address', address: text };
  if (WALLETCONNECT.test(text)) return { kind: 'unsupported_wc' };
  if (text.slice(0, SCHEME.length).toLowerCase() !== SCHEME) {
    return { kind: 'invalid' };
  }
  const match = LINK_BODY.exec(text.slice(SCHEME.length));
  const address = match?.[1];
  if (match === null || address === undefined) return { kind: 'invalid' };
  const chainDigits = match[2];
  // `\d+` within the length limit always parses; any value is fine here —
  // an id the app does not know is reported as such by the send form.
  return chainDigits === undefined
    ? { kind: 'address', address }
    : { kind: 'address', address, qrChainId: BigInt(chainDigits) };
}
