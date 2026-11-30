/**
 * NetworkBadge — the badge always names the execution chain: the store
 * holds a bigint (`1n` Ethereum when none was chosen), so there is no
 * empty state to hide.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NetworkBadge } from '../NetworkBadge';
import { useNetworkStore } from '../../stores/networkStore';

function badgeLabel(): string | undefined {
  let tree: renderer.ReactTestRenderer | undefined;
  act(() => {
    tree = renderer.create(<NetworkBadge />);
  });
  const node = tree!.root.findAll(
    (n) =>
      typeof n.props?.accessibilityLabel === 'string' &&
      n.props.accessibilityLabel.startsWith('Network: '),
  )[0];
  return node?.props.accessibilityLabel as string | undefined;
}

describe('NetworkBadge', () => {
  it('names Ethereum for the default execution chain', () => {
    useNetworkStore.setState({ executionChainId: 1n });
    expect(badgeLabel()).toBe('Network: Ethereum');
  });

  it('names a known chain from the chain table', () => {
    useNetworkStore.setState({ executionChainId: 8453n });
    expect(badgeLabel()).toBe('Network: Base');
  });

  it('falls back to the numeric id for an unknown chain', () => {
    useNetworkStore.setState({ executionChainId: 99999n });
    expect(badgeLabel()).toBe('Network: Chain 99999');
  });
});
