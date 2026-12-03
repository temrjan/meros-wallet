/**
 * SendScreen — Phase 5 M3b.
 *
 * Input form for the ETH-send flow. Pure UI + JS validation; the
 * actual preview + broadcast lifecycle lives in `ConfirmSendScreen`
 * (next stack screen, M3b C3). This split keeps the input surface
 * separate from the irreversible action so the user gets a natural
 * back-button "amend" step between filling the form and approving.
 *
 *   ┌──────────────────────┐
 *   │ ← Back   Send ETH    │
 *   │      [Base]          │  NetworkBadge — the execution chain;
 *   │  RECIPIENT           │  tap opens the "Send from" sheet
 *   │  [0x...           ]  │
 *   │  AMOUNT  Bal: 0.5 ETH│
 *   │  [0.00     ETH MAX]  │
 *   │  (hint about MAX)    │
 *   │  Network fee  next…  │
 *   │  ─────────────────── │
 *   │  [Review transaction]│  primary CTA, disabled until valid
 *   └──────────────────────┘
 *
 * JS validation here exists for UX (immediate feedback, disabled CTA);
 * security validation runs on the Rust side via `parse_address` and
 * `parse_u256` inside `previewSend` / `sendEth`.
 *
 * Displayed balance, `insufficientFunds`, and `MAX` are scoped to the
 * current execution chain (`executionChainId`, `1n` by default) from
 * `balance.chains` so funds on one network (e.g. Sepolia) never mask an
 * empty balance on another.
 *
 * Initial chain: when the screen is opened from an asset row, the route's
 * `chainId` becomes the execution chain and is kept, even when it holds
 * nothing. Otherwise, once `balance` is loaded, the screen checks the
 * execution chain a single time (see `pickInitialSendChain`). A funded,
 * healthy chain is kept; an empty or failed one is replaced by the visible
 * healthy chain holding the most ETH. Later balance refreshes never
 * override the user's pick in the "Send from" sheet.
 *
 * The chosen chain crosses to `ConfirmSend` as a decimal string, so the
 * preview and the signature are built for exactly this chain.
 *
 * Scanning: the icon in the recipient field opens `Scan`, which comes back
 * to this same screen with `scanned` params. Each scanned object fills the
 * recipient once; the amount and the chain stay as they are. When the code
 * named another chain than the one selected, a notice under the recipient
 * says so — the chain is never switched for the owner. The notice follows
 * the selected chain (it goes away once they match) and is dropped when the
 * owner edits the recipient by hand.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { UnifiedBalance } from 'react-native-meros-bridge';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { ChainLogo } from '../../components/ChainLogo';
import { NetworkBadge } from '../../components/NetworkBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScanIcon } from '../../components/ScanIcon';
import { usePalette } from '../../hooks/usePalette';
import { useNetwork } from '../../hooks/useNetwork';
import { useWallet } from '../../hooks/useWallet';
import { checkAddress, type AddressCheck } from '../../lib/address';
import { getChainById, visibleChains } from '../../lib/chains';
import { formatWeiToEth, parseEthToWei } from '../../lib/ethAmount';
import { useNetworkStore } from '../../stores/networkStore';
import { typography } from '../../theme/tokens';
import type { UnlockedParamList } from '../../navigation/types';

type Nav = NativeStackNavigationProp<UnlockedParamList, 'Send'>;
type SendRoute = RouteProp<UnlockedParamList, 'Send'>;

/** A supported chain named by the route's decimal `chainId`, else `undefined`. */
function routeChainId(raw: string | undefined): bigint | undefined {
  if (raw === undefined || !/^[1-9]\d*$/.test(raw)) return undefined;
  return getChainById(BigInt(raw))?.chainId;
}

// Recipient check: `0x` + 40 hex digits, and for digits in mixed case the
// EIP-55 checksum (`checkAddress`). It runs on every edit so a mistyped
// address disables Review with a hint under the field. Rust `parse_address`
// applies the same rule in `previewSend` and stays the source of truth.
const RECIPIENT_ERROR: Record<Exclude<AddressCheck, 'valid'>, string> = {
  malformed: 'Invalid Ethereum address',
  bad_checksum: 'Address checksum does not match — check it for a typo',
};

// Strip the trailing `' ETH'` suffix from `formatWeiToEth` for use as
// the bare numeric input value.
function strippedAmount(weiDec: string): string {
  return formatWeiToEth(weiDec).replace(' ETH', '');
}

/** A route's decimal chain id as a bigint; anything else → `undefined`. */
function decimalChainId(raw: string | undefined): bigint | undefined {
  if (raw === undefined || !/^\d+$/.test(raw)) return undefined;
  return BigInt(raw);
}

/**
 * Digits of an unknown chain id the notice shows before cutting it with "…".
 * 16 digits hold every chain id wallets accept (the largest safe one,
 * 4503599627370476, has 16); a code can carry far more, and the notice
 * must not grow with it.
 */
const NOTICE_CHAIN_ID_DIGITS = 16;

/**
 * The notice shown when a scanned code named a chain other than the selected
 * one; `null` when there is nothing to say.
 */
function qrChainNotice(qrChainId: bigint | undefined, selected: bigint): string | null {
  if (qrChainId === undefined || qrChainId === selected) return null;
  const chain = getChainById(qrChainId);
  if (chain !== undefined) {
    return `QR specifies ${chain.name}; verify selected network before sending`;
  }
  const digits = qrChainId.toString();
  const shown =
    digits.length > NOTICE_CHAIN_ID_DIGITS
      ? `${digits.slice(0, NOTICE_CHAIN_ID_DIGITS)}…`
      : digits;
  return `QR specifies a network Meros Wallet does not support (chain ID ${shown}); verify selected network before sending`;
}

/** Ethereum mainnet: the fallback when no visible chain is healthy. */
const FALLBACK_CHAIN_ID = 1n;

/** Native balance of `chainId` in `balance.chains`; absent or malformed → `0n`. */
function chainWei(balance: UnifiedBalance, chainId: bigint): bigint {
  const entry = balance.chains.find((c) => c.chainId === chainId);
  if (entry === undefined) return 0n;
  try {
    return BigInt(entry.balanceWei);
  } catch {
    return 0n;
  }
}

/**
 * Chain the send form should start on.
 *
 * - The current chain is kept when it is healthy (not in `failedChainIds`)
 *   and holds a non-zero balance.
 * - Otherwise the visible (`!testnet || showTestnets`) healthy chain with
 *   the highest balance wins; ties go to the earlier chain in
 *   `supportedChains()` order.
 * - When no visible healthy chain holds funds and the current chain failed,
 *   the first visible healthy chain is used (`1n` when there is none).
 * - When no visible healthy chain holds funds and the current chain is
 *   healthy, it is kept.
 */
function pickInitialSendChain(
  current: bigint,
  balance: UnifiedBalance,
  showTestnets: boolean,
): bigint {
  const failed = new Set(balance.failedChainIds);
  const currentFailed = failed.has(current);
  if (!currentFailed && chainWei(balance, current) > 0n) return current;

  const healthy = visibleChains(showTestnets).filter((c) => !failed.has(c.chainId));
  let best: bigint | undefined;
  let bestWei = 0n;
  for (const chain of healthy) {
    const wei = chainWei(balance, chain.chainId);
    if (wei > bestWei) {
      best = chain.chainId;
      bestWei = wei;
    }
  }
  if (best !== undefined) return best;
  if (currentFailed) return healthy[0]?.chainId ?? FALLBACK_CHAIN_ID;
  return current;
}

function SendScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<Nav>();
  const route = useRoute<SendRoute>();
  const chainFromRow = useMemo(
    () => routeChainId(route.params?.chainId),
    [route.params?.chainId],
  );
  const { balance } = useWallet();
  const { executionChainId, setExecutionChainId } = useNetwork();
  const showTestnets = useNetworkStore((s) => s.showTestnets);
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('');
  const [maxApplied, setMaxApplied] = useState(false);
  const [selectorOpen, setSelectorOpen] = useState(false);
  /** Chain id named by the last scanned code; reported, never selected. */
  const [qrChainId, setQrChainId] = useState<bigint | undefined>(undefined);
  const p = usePalette();

  const activeChainId = executionChainId;

  // Each scan hands over a new `scanned` object (merged into this route's
  // params by `Scan`); apply each object once. Only the recipient is taken.
  const scanned = route.params?.scanned;
  useEffect(() => {
    if (scanned === undefined) return;
    setRecipient(scanned.address);
    setQrChainId(decimalChainId(scanned.qrChainId));
  }, [scanned]);

  const handleRecipientChange = useCallback((value: string) => {
    setRecipient(value);
    setQrChainId(undefined);
  }, []);

  const chainNotice = qrChainNotice(qrChainId, activeChainId);

  // One check per mount, on the first loaded balance: a later refresh must
  // not move the user off a chain they picked in the sheet.
  const initialChainChecked = useRef(false);
  // A chain handed over by an asset row is the user's explicit pick: set it
  // and mark the initial check done, so the automatic pick below never moves
  // the form off it, not even off an empty chain.
  useEffect(() => {
    if (chainFromRow === undefined) return;
    initialChainChecked.current = true;
    setExecutionChainId(chainFromRow);
  }, [chainFromRow, setExecutionChainId]);
  useEffect(() => {
    if (initialChainChecked.current || balance === undefined) return;
    initialChainChecked.current = true;
    const next = pickInitialSendChain(executionChainId, balance, showTestnets);
    if (next !== executionChainId) {
      setExecutionChainId(next);
    }
  }, [balance, executionChainId, showTestnets, setExecutionChainId]);

  const sheetChains = useMemo(() => {
    const failed = new Set(balance?.failedChainIds ?? []);
    return visibleChains(showTestnets).map((chain) => ({
      chain,
      failed: failed.has(chain.chainId),
      balanceWei: balance?.chains.find((c) => c.chainId === chain.chainId)?.balanceWei,
    }));
  }, [balance, showTestnets]);

  const selectedChainBalance = useMemo(() => {
    if (balance === undefined) return undefined;
    return balance.chains.find((c) => c.chainId === activeChainId);
  }, [balance, activeChainId]);

  const balanceWei = useMemo<bigint | null>(() => {
    if (selectedChainBalance === undefined) return null;
    try {
      return BigInt(selectedChainBalance.balanceWei);
    } catch (e: unknown) {
      // Rust U256 → decimal-string contract makes this unreachable unless the
      // bridge regresses; log in dev so it cannot fail silently.
      if (__DEV__) {
        console.warn('walletStore.balance.chains[].balanceWei malformed', e);
      }
      return null;
    }
  }, [selectedChainBalance]);

  const amountWei = useMemo<bigint | null>(() => parseEthToWei(amount), [amount]);

  const trimmedRecipient = recipient.trim();
  const addressCheck = useMemo(() => checkAddress(trimmedRecipient), [trimmedRecipient]);
  const addressValid = addressCheck === 'valid';
  const addressError =
    trimmedRecipient === '' || addressCheck === 'valid' ? null : RECIPIENT_ERROR[addressCheck];
  const amountValid = amountWei !== null;
  const insufficientFunds =
    amountValid && balanceWei !== null && amountWei > balanceWei;
  const canReview = addressValid && amountValid && !insufficientFunds;

  const handleAmountChange = useCallback((value: string) => {
    setAmount(value);
    setMaxApplied(false);
  }, []);

  const handleMax = useCallback(() => {
    if (selectedChainBalance === undefined || balanceWei === null || balanceWei === 0n) {
      return;
    }
    setAmount(strippedAmount(selectedChainBalance.balanceWei));
    setMaxApplied(true);
  }, [selectedChainBalance, balanceWei]);

  const handleReview = useCallback(() => {
    if (!canReview || amountWei === null) return;
    navigation.navigate('ConfirmSend', {
      to: trimmedRecipient,
      amountWei: amountWei.toString(),
      chainId: activeChainId.toString(),
    });
  }, [canReview, amountWei, trimmedRecipient, navigation, activeChainId]);

  return (
    <View className="flex-1 bg-canvas">
      <PageHeader title="Send ETH" onBack={() => navigation.goBack()} />
      <ScrollView
        // eslint-disable-next-line react-native/no-inline-styles -- form padding is layout-only, no token in the design system yet.
        contentContainerStyle={{ paddingBottom: 16 }}
        className="flex-1"
      >
        <Pressable
          onPress={() => setSelectorOpen(true)}
          className="flex-row justify-center mt-4"
          accessibilityLabel="Change network"
        >
          <NetworkBadge />
        </Pressable>

        <View className="mx-6 mt-6">
          <Text className="text-ink-muted text-xs uppercase tracking-wide mb-1">
            Recipient
          </Text>
          <View className="flex-row items-center bg-canvas border border-ink-muted rounded-xl pl-4 pr-1">
            <TextInput
              value={recipient}
              onChangeText={handleRecipientChange}
              placeholder="0x..."
              placeholderTextColor="#8A8CAC"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              className="flex-1 py-3 text-ink-primary font-mono"
              accessibilityLabel="Recipient address"
            />
            <Pressable
              onPress={() => navigation.navigate('Scan', { from: 'send' })}
              accessibilityRole="button"
              accessibilityLabel="Scan recipient QR code"
              hitSlop={8}
              className="p-2.5"
            >
              <ScanIcon color={p.ink.primary} size={22} />
            </Pressable>
          </View>
          {addressError !== null && (
            <Text
              accessibilityLabel="Recipient address error"
              accessibilityLiveRegion="polite"
              className="text-semantic-danger text-xs mt-2"
            >
              {addressError}
            </Text>
          )}
          {chainNotice !== null && (
            <Text
              accessibilityLiveRegion="polite"
              className="text-ink-muted text-xs mt-2"
            >
              {chainNotice}
            </Text>
          )}
        </View>

        <View className="mx-6 mt-6">
          <View className="flex-row justify-between items-baseline mb-1">
            <Text className="text-ink-muted text-xs uppercase tracking-wide">
              Amount
            </Text>
            {selectedChainBalance !== undefined && (
              <Text
                accessibilityLabel="Selected chain balance"
                className="text-ink-muted text-xs"
              >
                Balance: {formatWeiToEth(selectedChainBalance.balanceWei)}
              </Text>
            )}
          </View>
          <View className="flex-row items-center bg-canvas border border-ink-muted rounded-xl px-4 py-3">
            <TextInput
              value={amount}
              onChangeText={handleAmountChange}
              placeholder="0.00"
              placeholderTextColor="#8A8CAC"
              keyboardType="decimal-pad"
              className="flex-1 text-ink-primary text-xl font-serif-medium"
              style={{ fontVariant: typography.tabularNums }}
              accessibilityLabel="Amount in ETH"
            />
            <Text className="text-ink-muted text-sm mr-2">ETH</Text>
            <Button
              onPress={handleMax}
              variant="secondary"
              size="sm"
              accessibilityLabel="Use max balance"
              disabled={balanceWei === null || balanceWei === 0n}
            >
              MAX
            </Button>
          </View>
          {maxApplied && (
            <Text
              accessibilityLabel="Max balance hint"
              className="text-ink-muted text-xs mt-2"
            >
              Sending full balance — network fee will reduce the received amount.
            </Text>
          )}
          {insufficientFunds && (
            <Text
              accessibilityLabel="Insufficient funds error"
              className="text-semantic-danger text-xs mt-2"
            >
              Amount exceeds available balance.
            </Text>
          )}
        </View>

        <View className="mx-6 mt-6 rounded-2xl bg-surface-card p-4 flex-row justify-between">
          <Text className="text-ink-muted text-sm">Network fee</Text>
          <Text className="text-ink-muted text-sm">Calculated on next step</Text>
        </View>
      </ScrollView>

      <Modal
        isOpen={selectorOpen}
        onClose={() => setSelectorOpen(false)}
        // Room for every visible chain row (logo + balance) with testnets on.
        snapPoints={['60%']}
      >
        <Text className="text-ink-primary text-lg font-medium mb-4">
          Send from
        </Text>
        {sheetChains.map(({ chain, failed, balanceWei: rowWei }) => {
          const active = chain.chainId === activeChainId;
          return (
            <Pressable
              key={chain.key}
              disabled={failed}
              onPress={() => {
                // A failed chain has no fresh balance or nonce: never sign on it.
                if (failed) return;
                setExecutionChainId(chain.chainId);
                setMaxApplied(false);
                setSelectorOpen(false);
              }}
              accessibilityLabel={chain.name}
              accessibilityState={{ disabled: failed, selected: active }}
              className={`flex-row items-center py-3 border-b border-ink-muted/20 ${
                active ? 'bg-surface-card/50' : ''
              } ${failed ? 'opacity-50' : ''}`}
            >
              <ChainLogo chainId={chain.chainId} testnet={chain.testnet} name={chain.name} size={32} />
              <View className="flex-1 ml-3">
                <Text
                  className={`text-base ${
                    active ? 'text-ink-primary font-semibold' : 'text-ink-primary'
                  }`}
                >
                  {chain.name}
                </Text>
                {chain.testnet && <Text className="text-ink-muted text-xs">Testnet</Text>}
              </View>
              {failed ? (
                <Text className="text-semantic-danger text-xs">Couldn't refresh</Text>
              ) : (
                rowWei !== undefined && (
                  <Text className="text-ink-primary text-sm">{formatWeiToEth(rowWei)}</Text>
                )
              )}
              <View className="w-6 items-end">
                {active && <Text className="text-semantic-success text-sm">✓</Text>}
              </View>
            </Pressable>
          );
        })}
      </Modal>

      <View
        style={{ paddingBottom: insets.bottom + 16 }}
        className="mx-6"
      >
        <Button
          onPress={handleReview}
          variant="primary"
          size="lg"
          disabled={!canReview}
          accessibilityLabel="Review transaction"
        >
          Review transaction
        </Button>
      </View>
    </View>
  );
}

export default SendScreen;
