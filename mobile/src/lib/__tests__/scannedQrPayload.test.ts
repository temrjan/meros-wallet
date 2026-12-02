/**
 * parseScannedQrPayload — what a scanned code or pasted link may hand to the
 * send form: a recipient address and the chain id the code names, nothing
 * else. Results are compared whole (`toEqual`), so an extra field such as an
 * amount fails the comparison.
 */

import { MAX_SCANNED_PAYLOAD_LENGTH, parseScannedQrPayload } from '../scannedQrPayload';

const ADDR = '0x9f2A44d1c3B5e6F7a8b9C0d1E2f3a4B5c6D7b0c2';
const BOB = '0x1111111111111111111111111111111111111111';

describe('parseScannedQrPayload', () => {
  it('a bare address, as written (mixed case kept), surrounding blanks trimmed', () => {
    expect(parseScannedQrPayload(ADDR)).toEqual({ kind: 'address', address: ADDR });
    expect(parseScannedQrPayload(`  ${ADDR}\n`)).toEqual({ kind: 'address', address: ADDR });
  });

  it('ethereum:0x…@8453?value=1e18 gives the address and the chain id, and no amount', () => {
    expect(parseScannedQrPayload(`ethereum:${ADDR}@8453?value=1e18`)).toEqual({
      kind: 'address',
      address: ADDR,
      qrChainId: 8453n,
    });
  });

  it('a link without a chain id has no qrChainId', () => {
    expect(parseScannedQrPayload(`ethereum:${ADDR}`)).toEqual({ kind: 'address', address: ADDR });
    expect(parseScannedQrPayload(`ethereum:${ADDR}?value=1&gas=21000`)).toEqual({
      kind: 'address',
      address: ADDR,
    });
  });

  it('a token transfer link is refused as a whole, not read as the token address', () => {
    expect(
      parseScannedQrPayload(`ethereum:${ADDR}/transfer?address=${BOB}&uint256=1`),
    ).toEqual({ kind: 'invalid' });
    expect(parseScannedQrPayload(`ethereum:${ADDR}@1/transfer?address=${BOB}`)).toEqual({
      kind: 'invalid',
    });
    expect(parseScannedQrPayload(`ethereum:${ADDR}/approve`)).toEqual({ kind: 'invalid' });
  });

  it('wc: links are refused with their own kind, in any letter case', () => {
    expect(parseScannedQrPayload('wc:abc@2?relay-protocol=irn&symKey=00')).toEqual({
      kind: 'unsupported_wc',
    });
    expect(parseScannedQrPayload('WC:abc@2')).toEqual({ kind: 'unsupported_wc' });
  });

  it('anything else is invalid', () => {
    for (const raw of [
      '',
      'hello',
      `bitcoin:${ADDR}`,
      ADDR.slice(0, -1),
      `${ADDR}0`,
      `0X${ADDR.slice(2)}`,
      `ethereum:${ADDR.slice(0, -1)}`,
      `ethereum:${ADDR}@`,
      `ethereum:${ADDR}@base`,
      `xethereum:${ADDR}`,
    ]) {
      expect(parseScannedQrPayload(raw)).toEqual({ kind: 'invalid' });
    }
  });

  it('pay- prefix and any letter case of the scheme are accepted', () => {
    expect(parseScannedQrPayload(`ethereum:pay-${ADDR}@10`)).toEqual({
      kind: 'address',
      address: ADDR,
      qrChainId: 10n,
    });
    expect(parseScannedQrPayload(`ETHEREUM:${ADDR}`)).toEqual({ kind: 'address', address: ADDR });
    expect(parseScannedQrPayload(`Ethereum:pay-${ADDR}`)).toEqual({ kind: 'address', address: ADDR });
  });

  it('input longer than the limit is refused before parsing; at the limit it is parsed', () => {
    const link = `ethereum:${ADDR}?note=`;
    const atLimit = link + 'a'.repeat(MAX_SCANNED_PAYLOAD_LENGTH - link.length);
    expect(atLimit).toHaveLength(MAX_SCANNED_PAYLOAD_LENGTH);
    expect(parseScannedQrPayload(atLimit)).toEqual({ kind: 'address', address: ADDR });
    expect(parseScannedQrPayload(`${atLimit}a`)).toEqual({ kind: 'invalid' });
    // The limit applies to the raw text: blanks around an address count.
    const padded = ' '.repeat(MAX_SCANNED_PAYLOAD_LENGTH) + ADDR;
    expect(parseScannedQrPayload(padded)).toEqual({ kind: 'invalid' });
    expect(parseScannedQrPayload('x'.repeat(1_000_000))).toEqual({ kind: 'invalid' });
  });

  it('a chain id far outside any known chain is reported, not thrown on', () => {
    const digits = '9'.repeat(100);
    expect(parseScannedQrPayload(`ethereum:${ADDR}@${digits}`)).toEqual({
      kind: 'address',
      address: ADDR,
      qrChainId: BigInt(digits),
    });
    expect(parseScannedQrPayload(`ethereum:${ADDR}@0`)).toEqual({
      kind: 'address',
      address: ADDR,
      qrChainId: 0n,
    });
  });
});
