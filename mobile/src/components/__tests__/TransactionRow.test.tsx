/**
 * TransactionRow — the row reads direction, status and chain from the
 * bridge record: the subtitle names the chain and the counterparty with the
 * direction's preposition, the direction icon carries a corner `ChainLogo`,
 * and a failed transfer strikes the amount through and shows "Failed".
 *
 * Trees are mounted through the shared helper, so the global afterEach
 * unmounts them before teardown. Colours, spacing and the badge look are
 * left to a visual check on a device.
 */

import React from 'react';
import renderer from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  LoaderCircle,
} from 'lucide-react-native';
import type { TransactionHistoryEntry } from 'react-native-rustok-bridge';
import { ChainLogo } from '../ChainLogo';
import { TransactionRow } from '../TransactionRow';
import { mount } from '../../testing/mount';

const baseEntry: TransactionHistoryEntry = {
  txHash: '0xabc',
  chainId: 11155111n,
  chainName: 'Sepolia',
  from: '0x6f7c8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f',
  to: '0xa1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  valueFormatted: '0.12 ETH',
  timestamp: 1_700_000_000n,
  timeAgo: '2h ago',
  status: 'confirmed',
  direction: 'sent',
};

const mountRow = (entry: TransactionHistoryEntry) =>
  mount(<TransactionRow entry={entry} onPress={() => undefined} />);

/** Every string rendered in the tree, in order. */
function texts(tree: renderer.ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => typeof n.props.children === 'string')
    .filter((n) => typeof n.type === 'string')
    .map((n) => String(n.props.children));
}

function amountNode(tree: renderer.ReactTestRenderer) {
  return tree.root.find(
    (n) => typeof n.type === 'string' && n.props.children === '0.12 ETH',
  );
}

describe('TransactionRow', () => {
  it('renders the sent variant without throwing', () => {
    expect(() =>
      renderer.create(
        <TransactionRow entry={baseEntry} onPress={() => undefined} />,
      ),
    ).not.toThrow();
  });

  it('renders the received variant without throwing', () => {
    expect(() =>
      renderer.create(
        <TransactionRow
          entry={{ ...baseEntry, direction: 'received' }}
          onPress={() => undefined}
        />,
      ),
    ).not.toThrow();
  });

  it('renders the pending variant without throwing', () => {
    expect(() =>
      renderer.create(
        <TransactionRow
          entry={{ ...baseEntry, status: 'pending', timeAgo: 'Pending' }}
          onPress={() => undefined}
        />,
      ),
    ).not.toThrow();
  });

  it('renders the self variant without throwing', () => {
    expect(() =>
      renderer.create(
        <TransactionRow
          entry={{ ...baseEntry, direction: 'self' }}
          onPress={() => undefined}
        />,
      ),
    ).not.toThrow();
  });

  it.each([
    ['sent', 'Sent', 'Base · to 0xa1b2…5678', ArrowUpRight],
    ['received', 'Received', 'Base · from 0x6f7c…4e5f', ArrowDownLeft],
    ['self', 'Transaction', 'Base · with 0x6f7c…4e5f', Activity],
  ] as const)(
    'a %s entry reads "%s" with the chain name and preposition in the subtitle',
    async (direction, label, subtitle, icon) => {
      const tree = await mountRow({
        ...baseEntry,
        chainId: 8453n,
        chainName: 'Base',
        direction,
      });
      const shown = texts(tree);
      expect(shown).toContain(label);
      expect(shown).toContain(subtitle);
      expect(tree.root.findAllByType(icon)).toHaveLength(1);
      expect(tree.root.findAllByType(LoaderCircle)).toHaveLength(0);
    },
  );

  it('puts the chain logo of the entry next to the direction icon', async () => {
    const tree = await mountRow({ ...baseEntry, chainId: 8453n, chainName: 'Base' });
    const logos = tree.root.findAllByType(ChainLogo);
    expect(logos).toHaveLength(1);
    expect(logos[0]?.props.chainId).toBe(8453n);
    expect(logos[0]?.props.testnet).toBe(false);
    expect(tree.root.findAllByType(ArrowUpRight)).toHaveLength(1);
  });

  it('marks a testnet entry logo as testnet', async () => {
    const tree = await mountRow(baseEntry);
    const logos = tree.root.findAllByType(ChainLogo);
    expect(logos[0]?.props.chainId).toBe(11155111n);
    expect(logos[0]?.props.testnet).toBe(true);
  });

  it('a failed transfer shows "Failed" and strikes the amount through', async () => {
    const tree = await mountRow({ ...baseEntry, status: 'failed' });
    const shown = texts(tree);
    expect(shown).toContain('Failed');
    expect(shown).not.toContain('2h ago');
    expect(StyleSheet.flatten(amountNode(tree).props.style)).toMatchObject({
      textDecorationLine: 'line-through',
    });
    expect(tree.root.findByProps({ accessibilityRole: 'button' }).props.accessibilityLabel)
      .toMatch(/^Failed: Sent 0\.12 ETH to 0xa1b2…5678 on Sepolia, /);
  });

  it('a confirmed transfer shows its time and an intact amount, without "Failed"', async () => {
    const tree = await mountRow(baseEntry);
    const shown = texts(tree);
    expect(shown).toContain('2h ago');
    expect(shown).not.toContain('Failed');
    expect(StyleSheet.flatten(amountNode(tree).props.style) ?? {}).not.toHaveProperty(
      'textDecorationLine',
    );
  });

  it('a pending transfer shows the spinner icon and "Pending", without "Failed"', async () => {
    const tree = await mountRow({ ...baseEntry, status: 'pending', timeAgo: 'Pending' });
    const shown = texts(tree);
    expect(shown).toContain('Pending');
    expect(shown).not.toContain('Failed');
    expect(tree.root.findAllByType(LoaderCircle)).toHaveLength(1);
    expect(tree.root.findAllByType(ArrowUpRight)).toHaveLength(0);
  });
});
