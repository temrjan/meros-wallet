/**
 * HomeBanner — visibility predicate and the two variants.
 *
 *   1. phraseBackupPending=true, phraseBackupLost=false, phase='unlocked'
 *      → backup banner; its CTA opens the backup modal at KeepItSafe.
 *   2. phraseBackupPending=true, phraseBackupLost=true → move-funds
 *      warning instead of the backup copy; tapping opens ShowPhrase (which
 *      renders the lost-phrase screen).
 *   3. phraseBackupPending=false → returns null.
 *   4. phase='locked' → returns null (defensive guard per § 4.9).
 *
 * The real Button / Pressable render; presses go through the `onPress`
 * prop of the node found by accessibility label. Navigation is mocked.
 */

import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

let mockPhraseBackupPending = false;
let mockPhraseBackupLost = false;
let mockPhase: 'loading' | 'no_wallet' | 'locked' | 'unlocked' = 'unlocked';

jest.mock('../../stores/pinSetupStore', () => ({
  usePinSetupStore: (selector: (s: unknown) => unknown) =>
    selector({
      phraseBackupPending: mockPhraseBackupPending,
      phraseBackupLost: mockPhraseBackupLost,
    }),
}));

jest.mock('../../stores/walletStore', () => ({
  useWalletStore: (selector: (s: unknown) => unknown) =>
    selector({ phase: mockPhase }),
}));

import { HomeBanner } from '../HomeBanner';

const BACKUP_TITLE = 'Back up your recovery phrase';
const LOST_TITLE = 'This wallet has no recovery phrase';
const LOST_SUBTITLE = 'Move your funds to another wallet before resetting.';

function texts(tr: renderer.ReactTestRenderer): string[] {
  return tr.root
    .findAllByType(Text)
    .map((n) => [n.props.children].flat().join(''));
}

function pressFirst(tr: renderer.ReactTestRenderer, label: string): void {
  const node = tr.root.findAll(
    (n) =>
      n.props?.accessibilityLabel === label &&
      typeof n.props?.onPress === 'function',
  )[0];
  if (node === undefined) throw new Error(`no pressable labelled ${label}`);
  act(() => {
    node.props.onPress();
  });
}

describe('HomeBanner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPhraseBackupPending = false;
    mockPhraseBackupLost = false;
    mockPhase = 'unlocked';
  });

  it('pending backup with the phrase still available shows the backup banner and opens KeepItSafe', () => {
    mockPhraseBackupPending = true;
    mockPhraseBackupLost = false;
    let tr!: renderer.ReactTestRenderer;
    act(() => {
      tr = renderer.create(<HomeBanner />);
    });
    const alerts = tr.root.findAll(
      (n) => n.props?.accessibilityRole === 'alert',
    );
    expect(alerts.length).toBeGreaterThan(0);
    expect(texts(tr)).toContain(BACKUP_TITLE);
    expect(texts(tr)).not.toContain(LOST_TITLE);

    pressFirst(tr, 'Back up recovery phrase now');
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('BackupPhrase', {
      screen: 'KeepItSafe',
    });
  });

  it('pending backup with the phrase lost shows the move-funds warning and opens ShowPhrase', () => {
    mockPhraseBackupPending = true;
    mockPhraseBackupLost = true;
    let tr!: renderer.ReactTestRenderer;
    act(() => {
      tr = renderer.create(<HomeBanner />);
    });
    expect(texts(tr)).toContain(LOST_TITLE);
    expect(texts(tr)).toContain(LOST_SUBTITLE);
    expect(texts(tr)).not.toContain(BACKUP_TITLE);
    expect(
      tr.root.findAll(
        (n) => n.props?.accessibilityLabel === 'Back up recovery phrase now',
      ),
    ).toHaveLength(0);

    pressFirst(tr, `${LOST_TITLE}. ${LOST_SUBTITLE}`);
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('BackupPhrase', {
      screen: 'ShowPhrase',
    });
  });

  it.each([false, true])(
    'returns null when phraseBackupPending=false (lost=%s)',
    (lost) => {
      mockPhraseBackupPending = false;
      mockPhraseBackupLost = lost;
      mockPhase = 'unlocked';
      const tr = renderer.create(<HomeBanner />);
      expect(tr.toJSON()).toBeNull();
    },
  );

  it('returns null when phase=locked (defensive guard against navigator-hierarchy refactor)', () => {
    mockPhraseBackupPending = true;
    mockPhase = 'locked';
    const tr = renderer.create(<HomeBanner />);
    expect(tr.toJSON()).toBeNull();
  });
});
