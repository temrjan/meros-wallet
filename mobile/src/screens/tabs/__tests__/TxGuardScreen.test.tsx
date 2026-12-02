/**
 * TxGuardScreen — render + interaction tests.
 *
 * Verifies form validation, analyze call wiring, result display,
 * and error handling. Uses the manual mock at
 * `mobile/__mocks__/react-native-rustok-bridge.ts`.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import {
  analyzeTransaction,
  ActionDto,
  SeverityDto,
  RuleCategoryDto,
} from 'react-native-rustok-bridge';
import TxGuardScreen from '../TxGuardScreen';
import { mount as sharedMount } from '../../../testing/mount';

const mockedAnalyzeTransaction = jest.mocked(analyzeTransaction);

// The header's Back button calls `goBack`; the route itself is covered on
// the real navigator in `navigation/__tests__/tabsDock.test.tsx`. One object
// for every render, as the real navigator gives.
const mockNavigation = { goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));

jest.mock('../../../components/Toast', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    hide: jest.fn(),
  },
}));

function findByA11y(tree: renderer.ReactTestRenderer, label: string) {
  return tree.root.findByProps({ accessibilityLabel: label });
}

async function changeText(
  tree: renderer.ReactTestRenderer,
  label: string,
  value: string,
) {
  await act(async () => {
    findByA11y(tree, label).props.onChangeText(value);
  });
}

async function press(tree: renderer.ReactTestRenderer, label: string) {
  await act(async () => {
    findByA11y(tree, label).props.onPress();
  });
}

// Shared mount registers the tree for global teardown (unmountAll in
// jest.setup-after-env.js) so pending React work never outlives the test env.
const mount = () => sharedMount(<TxGuardScreen />);

describe('TxGuardScreen', () => {
  beforeEach(() => {
    mockedAnalyzeTransaction.mockReset();
    mockedAnalyzeTransaction.mockReturnValue({
      action: ActionDto.Allow,
      riskScore: 0,
      findings: [],
      description: 'No issues found',
    });
  });

  it('renders without throwing', async () => {
    await expect(mount()).resolves.toBeDefined();
  });

  it('disables Analyze button with empty to address', async () => {
    const tree = await mount();
    expect(findByA11y(tree, 'Analyze transaction').props.disabled).toBe(true);
  });

  it('enables Analyze when a valid address is entered', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    expect(findByA11y(tree, 'Analyze transaction').props.disabled).toBe(false);
  });

  it('shows error for malformed address', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', '0xabc');
    expect(findByA11y(tree, 'Recipient address').props.error).toBe(
      'Invalid Ethereum address',
    );
  });

  // EIP-55: a mixed-case address must match its checksum. The broken one is a
  // specification test case with its first letter's case swapped.
  it('refuses a mixed-case address whose checksum does not match, and never analyzes it', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');
    expect(findByA11y(tree, 'Recipient address').props.error).toBe(
      'Address checksum does not match — check it for a typo',
    );
    expect(findByA11y(tree, 'Analyze transaction').props.disabled).toBe(true);
    await press(tree, 'Analyze transaction');
    expect(mockedAnalyzeTransaction).not.toHaveBeenCalled();
  });

  it('analyzes a checksummed mixed-case address', async () => {
    const tree = await mount();
    const to = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
    await changeText(tree, 'Recipient address', to);
    expect(findByA11y(tree, 'Recipient address').props.error).toBeUndefined();
    await press(tree, 'Analyze transaction');
    expect(mockedAnalyzeTransaction).toHaveBeenCalledWith(to, '0x', '0');
  });

  it('calls analyzeTransaction and shows result on success', async () => {
    const tree = await mount();
    const to = '0x97beed7ff45dfe2d5802686821a0196070cf1951';
    await changeText(tree, 'Recipient address', to);
    await press(tree, 'Analyze transaction');

    expect(mockedAnalyzeTransaction).toHaveBeenCalledWith(to, '0x', '0');
    expect(() => findByA11y(tree, 'Verdict badge')).not.toThrow();
    expect(() => findByA11y(tree, 'Analyze another transaction')).not.toThrow();
  });

  it('shows findings when the verdict contains them', async () => {
    mockedAnalyzeTransaction.mockReturnValue({
      action: ActionDto.Warn,
      riskScore: 42,
      findings: [
        {
          rule: 'unusual-value',
          severity: SeverityDto.Warning,
          category: RuleCategoryDto.Send,
          description: 'Value is unusually high',
        },
      ],
      description: 'One warning found',
    });

    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    await press(tree, 'Analyze transaction');

    const badge = findByA11y(tree, 'Verdict badge');
    expect(badge).toBeDefined();
  });

  it('shows the risk meter filled to the verdict risk score, with "Risk N / 100"', async () => {
    mockedAnalyzeTransaction.mockReturnValue({
      action: ActionDto.Warn,
      riskScore: 42,
      findings: [],
      description: 'One warning found',
    });

    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    await press(tree, 'Analyze transaction');

    const score = tree.root.find(
      (n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Risk score',
    );
    expect(score.props.children).toBe('Risk 42 / 100');
    const meter = tree.root.find(
      (n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Risk meter',
    );
    const fills = meter.findAll(
      (n) => typeof n.type === 'string' && n !== meter && n.props.style !== undefined,
    );
    const widths = fills.map((n) => [n.props.style].flat(Infinity).find((st) => st?.width)?.width);
    expect(widths).toContain('42%');
  });

  it('shows Blocked verdict when action is Block', async () => {
    mockedAnalyzeTransaction.mockReturnValue({
      action: ActionDto.Block,
      riskScore: 99,
      findings: [],
      description: 'Known phishing address',
    });

    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    await press(tree, 'Analyze transaction');

    expect(() => findByA11y(tree, 'Verdict badge')).not.toThrow();
  });

  it('returns to form when Analyze another is pressed', async () => {
    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    await press(tree, 'Analyze transaction');
    expect(() => findByA11y(tree, 'Analyze another transaction')).not.toThrow();

    await press(tree, 'Analyze another transaction');
    expect(() => findByA11y(tree, 'Analyze transaction')).not.toThrow();
  });

  it('surfaces analyzeTransaction errors as inline text', async () => {
    mockedAnalyzeTransaction.mockImplementation(() => {
      throw new Error('Invalid address checksum');
    });

    const tree = await mount();
    await changeText(tree, 'Recipient address', '0x97beed7ff45dfe2d5802686821a0196070cf1951');
    await press(tree, 'Analyze transaction');

    expect(findByA11y(tree, 'Analysis error').props.children).toBe(
      'Invalid address checksum',
    );
  });
});
