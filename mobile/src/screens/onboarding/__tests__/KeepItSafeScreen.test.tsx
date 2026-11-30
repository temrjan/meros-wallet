/**
 * KeepItSafeScreen — first screen of the backup modal.
 *
 * Covers the defer path: `Skip for now — remind me later` (and Android
 * hardware back) closes the modal back to Tabs without touching the
 * one-shot reveal and keeps the backup pending, while Continue (after the
 * three acknowledgements) is the only way forward to ShowPhrase.
 *
 * The real Button / Switch components render here; presses are driven
 * through the `onPress` / `onValueChange` props of the nodes found by
 * accessibility label. `useNavigation` is mocked — без NavigationContainer
 * parent the hook throws on cold mount.
 */

const mockNavigate = jest.fn();
const mockDispatch = jest.fn();
const mockNavigationObj = { navigate: mockNavigate, dispatch: mockDispatch };

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual<object>('@react-navigation/native'),
  useNavigation: () => mockNavigationObj,
  useFocusEffect: (cb: () => void | (() => void)) => {
    cb();
  },
  CommonActions: {
    reset: (action: unknown) => ({ type: 'RESET', payload: action }),
  },
}));

const mockRevealMnemonic = jest.fn();
jest.mock('../../../lib/walletHandle', () => ({
  getWalletHandle: () => ({
    revealMnemonicForOnboarding: mockRevealMnemonic,
  }),
}));

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { BackHandler } from 'react-native';
import KeepItSafeScreen from '../KeepItSafeScreen';
import { usePinSetupStore } from '../../../stores/pinSetupStore';

const backHandlers: Array<() => boolean | null | undefined> = [];
jest.spyOn(BackHandler, 'addEventListener').mockImplementation(
  (_event, handler) => {
    backHandlers.push(handler);
    return { remove: () => undefined };
  },
);

const SKIP_LABEL = 'Skip for now — remind me later';
const CONTINUE_LABEL = 'Continue to recovery phrase';

function findPressable(tr: renderer.ReactTestRenderer, label: string) {
  const node = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel === label &&
      typeof n.props?.onPress === 'function',
  )[0];
  if (node === undefined) throw new Error(`no pressable labelled ${label}`);
  return node;
}

describe('KeepItSafeScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    backHandlers.length = 0;
    usePinSetupStore.getState().clearAll();
    usePinSetupStore.getState().setPhraseBackupPending(true);
  });

  it('renders without throwing', () => {
    expect(() => renderer.create(<KeepItSafeScreen />)).not.toThrow();
  });

  it('skip closes the modal to Tabs without revealing and keeps the backup pending', () => {
    let tr!: renderer.ReactTestRenderer;
    act(() => {
      tr = renderer.create(<KeepItSafeScreen />);
    });
    act(() => {
      findPressable(tr, SKIP_LABEL).props.onPress();
    });
    expect(mockRevealMnemonic).toHaveBeenCalledTimes(0);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0]?.[0]).toEqual({
      type: 'RESET',
      payload: { index: 0, routes: [{ name: 'Tabs' }] },
    });
    expect(usePinSetupStore.getState().phraseBackupPending).toBe(true);
    expect(usePinSetupStore.getState().phraseBackupLost).toBe(false);
  });

  it('hardware back takes the same exit as skip', () => {
    act(() => {
      renderer.create(<KeepItSafeScreen />);
    });
    const handler = backHandlers[backHandlers.length - 1];
    if (handler === undefined) throw new Error('no hardware back handler');
    let handled: boolean | null | undefined;
    act(() => {
      handled = handler();
    });
    expect(handled).toBe(true);
    expect(mockRevealMnemonic).toHaveBeenCalledTimes(0);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0]?.[0]).toEqual({
      type: 'RESET',
      payload: { index: 0, routes: [{ name: 'Tabs' }] },
    });
    expect(usePinSetupStore.getState().phraseBackupPending).toBe(true);
  });

  it('continue stays disabled until all three rules are acknowledged, then opens ShowPhrase', () => {
    let tr!: renderer.ReactTestRenderer;
    act(() => {
      tr = renderer.create(<KeepItSafeScreen />);
    });
    const continueDisabled = tr.root.findAll(
      (n) =>
        n.props?.accessibilityLabel === CONTINUE_LABEL &&
        n.props?.accessibilityState?.disabled === true,
    );
    expect(continueDisabled.length).toBeGreaterThan(0);

    for (const index of [1, 2, 3]) {
      const toggle = tr.root.findAll(
        (n) =>
          typeof n.props?.accessibilityLabel === 'string' &&
          n.props.accessibilityLabel.startsWith(`Acknowledgement ${index}:`) &&
          typeof n.props?.onValueChange === 'function',
      )[0];
      if (toggle === undefined) throw new Error(`no toggle ${index}`);
      act(() => {
        toggle.props.onValueChange(true);
      });
    }
    act(() => {
      findPressable(tr, CONTINUE_LABEL).props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('ShowPhrase');
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
