/**
 * historyErrors — mapping `TransactionHistory.errors` (`"<chain name>: …"`)
 * to the chains whose history did not load, for the current view.
 */

import {
  chainOfHistoryError,
  historyFailureText,
  historyFailures,
} from '../historyErrors';

const BASE_DOWN = 'Base: error sending request for url (https://base.blockscout.com/api)';
const OPTIMISM_DOWN = 'Optimism: parse JSON: expected value at line 1 column 1';
const SEPOLIA_DOWN = 'Sepolia: Max rate limit reached';

function ids(errors: string[], showTestnets: boolean, filter: Parameters<typeof historyFailures>[2]) {
  return historyFailures(errors, showTestnets, filter).chains.map((c) => c.chainId);
}

describe('historyErrors', () => {
  it('matches an error to the chain its prefix names', () => {
    expect(chainOfHistoryError(BASE_DOWN)?.chainId).toBe(8453n);
    expect(chainOfHistoryError('Arbitrum One: timeout')?.chainId).toBe(42161n);
    expect(chainOfHistoryError('Arbitrum Sepolia: timeout')?.chainId).toBe(421614n);
  });

  it('an error that names no supported chain is reported as unknown, not dropped', () => {
    expect(chainOfHistoryError('explorer unavailable')).toBeUndefined();
    // A name without the ": " separator is not a match either.
    expect(chainOfHistoryError('Base down')).toBeUndefined();
    const failures = historyFailures(['explorer unavailable'], false, 'all');
    expect(failures).toEqual({ chains: [], unknown: true });
    expect(historyFailureText(failures)).toBe("Couldn't load history for some networks");
  });

  it('All lists every visible chain that did not load, in chain order', () => {
    expect(ids([OPTIMISM_DOWN, BASE_DOWN], false, 'all')).toEqual([8453n, 10n]);
    expect(historyFailureText(historyFailures([OPTIMISM_DOWN, BASE_DOWN], false, 'all'))).toBe(
      "Couldn't load history for: Base, Optimism",
    );
  });

  it('a single-chain filter keeps only that chain', () => {
    expect(ids([BASE_DOWN, OPTIMISM_DOWN], false, 'eip155:8453')).toEqual([8453n]);
    expect(ids([OPTIMISM_DOWN], false, 'eip155:8453')).toEqual([]);
  });

  it('a failure of another chain is not shown under a single-chain filter', () => {
    // Base is a visible mainnet: without the filter its failure is shown.
    expect(ids(['Base: timeout'], false, 'all')).toEqual([8453n]);
    expect(historyFailures(['Base: timeout'], false, 'eip155:1').chains).toEqual([]);
  });

  it('a hidden testnet failure is not shown', () => {
    expect(historyFailures([SEPOLIA_DOWN], false, 'all')).toEqual({ chains: [], unknown: false });
    expect(historyFailureText(historyFailures([SEPOLIA_DOWN], false, 'all'))).toBeUndefined();
    expect(ids([SEPOLIA_DOWN], true, 'all')).toEqual([11155111n]);
  });

  it('names known chains and adds the unknown rest', () => {
    expect(historyFailureText(historyFailures([BASE_DOWN, '???'], false, 'all'))).toBe(
      "Couldn't load history for: Base, other networks",
    );
  });

  it('no errors, no line', () => {
    expect(historyFailureText(historyFailures([], true, 'all'))).toBeUndefined();
  });
});
