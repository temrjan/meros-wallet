//! `WalletHandle` — uniffi-exported facade over `meros-core` services.
//!
//! Constructed once per mobile app session via [`WalletHandle::new`].
//! Holds `Arc<WalletService>`, `Arc<MultiProvider>`, `Arc<ZeroXProvider>`,
//! `Arc<ExplorerClient>`. All methods are `async fn` and call the
//! underlying service; errors are mapped via [`crate::error::BindingsError`]
//! `From` impls (which log Rust-side via `tracing` before stripping
//! diagnostic context for the FFI return).

use std::sync::Arc;

use alloy_network::TransactionBuilder;
use alloy_primitives::keccak256;
use alloy_rpc_types_eth::TransactionRequest;
use alloy_signer::Signer;
use zeroize::Zeroizing;

use meros_core::account::delegation::{Delegation, DelegationError};
use meros_core::account::journal::Journal;
use meros_core::account::{Executor, delegate, history};
use meros_core::explorer::ExplorerClient;
use meros_core::http::build_http_client;
use meros_core::provider::MultiProvider;
use meros_core::sign;
use meros_core::swap::{self, SwapProvider, zero_x::ZeroXProvider};
use meros_core::wallet::WalletService;

use crate::error::{BindingsError, EncodingErrorKind, WalletErrorKind};
use crate::types::{
    CallDto, DelegationStatusDto, OperationDto, SendPreview, SendResult, SwapPreview, SwapQuote,
    SwapQuoteParams, TransactionHistory, TransactionHistoryEntry, TransactionPreview, VerdictDto,
    WalletInfo, parse_address, parse_b256, parse_bytes, parse_hex_bytes, parse_u256,
};

type RoutingPair = (Arc<MultiProvider>, Arc<ExplorerClient>);

struct RoutingState {
    direct: RoutingPair,
    proxy: RoutingPair,
    proxy_enabled: bool,
}

/// Mobile FFI facade. One instance per app session.
#[derive(uniffi::Object)]
pub struct WalletHandle {
    wallet: Arc<WalletService>,
    routing: std::sync::RwLock<RoutingState>,
    swap_provider: Arc<ZeroXProvider>,
    /// Local SQLite journal of account operations (`<data_dir>/journal.db`).
    journal: Journal,
    /// Serializes every broadcast path (`execute_operation`,
    /// `authorize_delegation`, `revoke_delegation` and the legacy
    /// `send_eth` / `send_transaction` / `execute_swap`): closes the
    /// concurrent-double-tap window of `Executor::execute` (circle 1 PR-1
    /// review finding 1, window b) and the nonce race between the legacy
    /// and journaled paths. The kill-between-broadcast-and-`mark_broadcast`
    /// window (a) stays open until the `send.rs`/`sign.rs` absorption
    /// (PR-4) — documented in `Executor::execute`.
    op_lock: tokio::sync::Mutex<()>,
}

/// Internal helpers — NOT exported over FFI (kept out of the
/// `#[uniffi::export]` impl block on purpose).
impl WalletHandle {
    /// Clone the active `Arc<MultiProvider>` selected by `proxy_enabled`.
    fn provider_arc(&self) -> Arc<MultiProvider> {
        self.routing_pair().0
    }

    /// Snapshot both `MultiProvider` and `ExplorerClient` atomically so
    /// `get_transaction_history` observes a consistent `proxy_enabled` pair.
    fn routing_pair(&self) -> RoutingPair {
        let guard = self.routing.read().expect("poisoned");
        let (provider, explorer) = if guard.proxy_enabled {
            &guard.proxy
        } else {
            &guard.direct
        };
        (Arc::clone(provider), Arc::clone(explorer))
    }

    /// Construct a handle with explicit `(direct, proxy)` routing pairs.
    /// Shared by [`Self::new`] and scenario tests so `set_proxy_enabled` and
    /// `routing_pair` execute a single unconditional code path.
    fn new_with_routing(
        data_dir: String,
        direct: RoutingPair,
        proxy: RoutingPair,
    ) -> Result<Arc<Self>, BindingsError> {
        std::fs::create_dir_all(&data_dir).map_err(|e| {
            tracing::error!(error = ?e, "create_dir_all(data_dir) failed");
            BindingsError::Wallet {
                kind: WalletErrorKind::Storage,
            }
        })?;
        let journal = Journal::open(std::path::Path::new(&data_dir).join("journal.db"))
            .map_err(BindingsError::from)?;
        let wallet = Arc::new(WalletService::new(data_dir));
        let swap_provider = Arc::new(ZeroXProvider::new(build_http_client()));
        Ok(Arc::new(Self {
            wallet,
            routing: std::sync::RwLock::new(RoutingState {
                direct,
                proxy,
                proxy_enabled: false,
            }),
            swap_provider,
            journal,
            op_lock: tokio::sync::Mutex::new(()),
        }))
    }

    /// Current signer or [`BindingsError::Wallet`] `NotUnlocked`.
    async fn require_signer(&self) -> Result<alloy_signer_local::PrivateKeySigner, BindingsError> {
        self.wallet
            .current_signer()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })
    }

    /// Current address or [`BindingsError::Wallet`] `NotUnlocked`.
    async fn require_address(&self) -> Result<alloy_primitives::Address, BindingsError> {
        let addr_str = self
            .wallet
            .current_address()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?;
        parse_address(&addr_str)
    }
}

#[uniffi::export(async_runtime = "tokio")]
impl WalletHandle {
    /// Construct a new handle rooted at `data_dir`.
    ///
    /// `data_dir` is the platform-specific app-private directory
    /// (Android: `Context.getFilesDir()`, iOS: documents directory).
    /// Created if missing (the operation journal `journal.db` is opened
    /// eagerly here, so the directory must exist).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] with `Storage` if `data_dir` cannot be
    /// created or the journal database cannot be opened.
    #[uniffi::constructor]
    pub fn new(data_dir: String) -> Result<Arc<Self>, BindingsError> {
        Self::new_with_routing(
            data_dir,
            (
                Arc::new(MultiProvider::default_chains()),
                Arc::new(ExplorerClient::new()),
            ),
            (
                Arc::new(MultiProvider::proxy_chains()),
                Arc::new(ExplorerClient::proxy()),
            ),
        )
    }

    // ─── Wallet lifecycle / info ────────────────────────────────

    /// Check whether a keystore exists in `data_dir`.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] on filesystem failure.
    pub async fn has_wallet(&self) -> Result<bool, BindingsError> {
        Ok(self.wallet.has_wallet().await?)
    }

    /// Whether the wallet is currently unlocked (keyring in memory).
    pub async fn is_wallet_unlocked(&self) -> bool {
        self.wallet.is_unlocked().await
    }

    /// Unlock the wallet using `password`. Returns the EIP-55 wallet id
    /// (Ethereum address) on success — saves the caller a follow-up
    /// `get_current_address` call and matches the Tauri `WalletInfo`
    /// DTO surface.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] for wrong password / not-found / Argon2id
    /// failure.
    pub async fn unlock_wallet(&self, password: String) -> Result<String, BindingsError> {
        self.wallet
            .unlock(Zeroizing::new(password))
            .await
            .map_err(BindingsError::from)
    }

    /// Lock the wallet (clear keyring from memory).
    pub async fn lock_wallet(&self) {
        self.wallet.lock().await;
    }

    /// Delete the wallet from this device: the operation journal (its
    /// history, pending operations included), its onboarding phrase file,
    /// its keystore, and the keyring in memory. Irreversible — without the
    /// recovery phrase the funds are lost. The app calls it only after the
    /// owner confirmed the wipe, and before it erases the unlock secret.
    ///
    /// The journal goes first and the keystore last, so a failure part-way
    /// leaves the wallet working; a failure after the journal is cleared
    /// costs only the local history. Holds the operation lock, so no
    /// operation is journaled while the wipe runs.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] with `Storage` when the journal cannot be
    /// cleared or a file cannot be removed; the keystore then stays on disk
    /// and the wallet stays open.
    pub async fn wipe_wallet(&self) -> Result<(), BindingsError> {
        let _permit = self.op_lock.lock().await;
        self.journal.delete_all()?;
        self.wallet.wipe_wallet().await.map_err(BindingsError::from)
    }

    /// Create a new wallet. Returns the EIP-55 [`WalletId`].
    ///
    /// The mnemonic is encrypted at rest in `data_dir`; retrieve once via
    /// [`WalletHandle::reveal_mnemonic_for_onboarding`].
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] for password validation, storage, or
    /// crypto failures.
    pub async fn create_wallet(&self, password: String) -> Result<String, BindingsError> {
        self.wallet
            .create_wallet(Zeroizing::new(password))
            .await
            .map_err(BindingsError::from)
    }

    /// Create a new wallet AND immediately reveal the mnemonic — composes
    /// [`create_wallet`](Self::create_wallet) +
    /// [`reveal_mnemonic_for_onboarding`](Self::reveal_mnemonic_for_onboarding).
    /// Used by the onboarding wizard for legacy "show once on creation"
    /// UX. Returns `WalletInfo` plus the mnemonic phrase.
    ///
    /// # Errors
    ///
    /// As [`create_wallet`](Self::create_wallet) and
    /// [`reveal_mnemonic_for_onboarding`](Self::reveal_mnemonic_for_onboarding).
    pub async fn create_wallet_with_mnemonic(
        &self,
        password: String,
    ) -> Result<WalletWithMnemonic, BindingsError> {
        let pwd = Zeroizing::new(password);
        let wallet_id = self
            .wallet
            .create_wallet(pwd.clone())
            .await
            .map_err(BindingsError::from)?;
        let phrase = self
            .wallet
            .reveal_mnemonic_for_onboarding(&wallet_id, pwd)
            .await
            .map_err(BindingsError::from)?;
        Ok(WalletWithMnemonic {
            info: WalletInfo {
                wallet_id: wallet_id.clone(),
                address: wallet_id,
            },
            mnemonic: phrase.to_string(),
        })
    }

    /// Import a wallet from an existing BIP-39 mnemonic phrase.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] for password / mnemonic validation /
    /// crypto failures.
    pub async fn import_wallet_from_mnemonic(
        &self,
        phrase: String,
        password: String,
    ) -> Result<String, BindingsError> {
        self.wallet
            .import_from_mnemonic(Zeroizing::new(phrase), Zeroizing::new(password))
            .await
            .map_err(BindingsError::from)
    }

    /// Reveal the onboarding mnemonic — one-shot, atomic.
    ///
    /// # FFI boundary semantics
    ///
    /// The returned `String` is no longer Zeroizing past the FFI hop.
    /// The mobile caller MUST clear it from React state / Swift Keychain
    /// after the user confirms the phrase. Rust-side cannot enforce
    /// zeroize past the boundary.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] with `MnemonicAlreadyRevealed` /
    /// `WrongPassword` / storage variants.
    pub async fn reveal_mnemonic_for_onboarding(
        &self,
        wallet_id: String,
        password: String,
    ) -> Result<String, BindingsError> {
        self.wallet
            .reveal_mnemonic_for_onboarding(&wallet_id, Zeroizing::new(password))
            .await
            .map(|z| z.to_string())
            .map_err(BindingsError::from)
    }

    /// Render the current wallet address as an EIP-681 QR-code SVG.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] when locked or rendering fails.
    pub async fn get_wallet_qr_svg(&self) -> Result<String, BindingsError> {
        self.wallet
            .current_qr_svg()
            .await
            .map_err(BindingsError::from)
    }

    /// Current wallet address (EIP-55 hex), or `None` if locked.
    pub async fn get_current_address(&self) -> Option<String> {
        self.wallet.current_address().await
    }

    /// Cross-chain balance summary.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] with `NotUnlocked` if locked.
    pub async fn get_wallet_balance(&self) -> Result<crate::types::UnifiedBalance, BindingsError> {
        let provider = self.provider_arc();
        let balance = self
            .wallet
            .balance(provider.as_ref())
            .await
            .map_err(BindingsError::from)?;
        Ok(balance.into())
    }

    /// Preferred chain id set by the user (for UI network badge).
    /// `None` if the wallet is locked or no chain has been selected yet.
    pub async fn get_chain_id(&self) -> Option<u64> {
        self.wallet.get_chain_id().await
    }

    /// Set the preferred chain id for the unlocked wallet.
    /// Persists only in-memory; the caller should persist to MMKV
    /// for cross-session survival.
    pub async fn set_chain_id(&self, chain_id: u64) {
        self.wallet.set_chain_id(chain_id).await;
    }

    /// Primary chain id (fallback for send when no preferred chain set).
    /// `None` if no chains configured.
    pub async fn get_primary_chain_id(&self) -> Option<u64> {
        self.provider_arc().primary_chain_id()
    }

    /// Toggle RPC and Blockscout explorer proxy routing (Cloudflare Worker) on or off.
    /// Switches the active `(MultiProvider, ExplorerClient)` pair atomically;
    /// in-flight calls continue on their cloned `Arc` instances.
    pub async fn set_proxy_enabled(&self, enabled: bool) {
        self.routing.write().expect("poisoned").proxy_enabled = enabled;
    }

    /// Whether RPC and explorer proxy routing is currently enabled.
    pub async fn is_proxy_enabled(&self) -> bool {
        self.routing.read().expect("poisoned").proxy_enabled
    }

    // ─── Native send (preview + execute) ────────────────────────

    /// Preview a native ETH send (txguard analysis + route for the
    /// preferred chain). Does NOT broadcast.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed inputs;
    /// [`BindingsError::Send`] / [`BindingsError::Rpc`] / [`BindingsError::Wallet`]
    /// for routing / RPC / wallet-state failures.
    pub async fn preview_send(
        &self,
        to: String,
        amount_wei: String,
    ) -> Result<SendPreview, BindingsError> {
        let to_addr = parse_address(&to)?;
        let amount = parse_u256(&amount_wei)?;
        let provider = self.provider_arc();
        let preview = self
            .wallet
            .preview_send(provider.as_ref(), to_addr, amount)
            .await
            .map_err(BindingsError::from)?;
        Ok(preview.into())
    }

    /// Execute a native ETH send. Returns broadcast tx hash + chain id.
    ///
    /// # Errors
    ///
    /// As [`preview_send`](Self::preview_send), plus
    /// [`BindingsError::Send`] with `Transaction` for broadcast failure.
    pub async fn send_eth(
        &self,
        to: String,
        amount_wei: String,
    ) -> Result<SendResult, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let to_addr = parse_address(&to)?;
        let amount = parse_u256(&amount_wei)?;
        let provider = self.provider_arc();
        let result = self
            .wallet
            .execute_send(provider.as_ref(), to_addr, amount)
            .await
            .map_err(BindingsError::from)?;
        Ok(result.into())
    }

    // ─── Generic transaction (preview + send) ───────────────────

    /// Preview an arbitrary transaction (txguard + gas estimate). Used by
    /// swap calldata, ERC-20 approvals, contract calls.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] / [`BindingsError::Send`] /
    /// [`BindingsError::Rpc`].
    pub async fn preview_transaction(
        &self,
        to: String,
        data: String,
        value: String,
        chain_id: u64,
    ) -> Result<TransactionPreview, BindingsError> {
        let from = self
            .wallet
            .current_address()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?
            .parse::<alloy_primitives::Address>()
            .map_err(|_| BindingsError::Encoding {
                kind: EncodingErrorKind::Address,
            })?;
        let tx = TransactionRequest::default()
            .with_to(parse_address(&to)?)
            .with_value(parse_u256(&value)?)
            .with_input(parse_bytes(&data)?)
            .with_chain_id(chain_id);
        let provider = self.provider_arc();
        let preview = sign::preview_transaction(provider.as_ref(), &tx, from, chain_id)
            .await
            .map_err(BindingsError::from)?;
        Ok(preview.into())
    }

    /// Sign and broadcast an arbitrary transaction. Returns tx hash.
    ///
    /// # Errors
    ///
    /// As [`preview_transaction`](Self::preview_transaction), plus
    /// [`BindingsError::Blocked`] with the risk score and reason if the
    /// txguard verdict is Block.
    pub async fn send_transaction(
        &self,
        to: String,
        data: String,
        value: String,
        chain_id: u64,
    ) -> Result<String, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let signer = self
            .wallet
            .current_signer()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?;
        let tx = TransactionRequest::default()
            .with_to(parse_address(&to)?)
            .with_value(parse_u256(&value)?)
            .with_input(parse_bytes(&data)?)
            .with_chain_id(chain_id);
        let provider = self.provider_arc();
        let hash =
            sign::sign_and_send_transaction_with_signer(&signer, provider.as_ref(), tx, chain_id)
                .await
                .map_err(BindingsError::from)?;
        Ok(format!("{hash:#x}"))
    }

    // ─── Signing primitives ─────────────────────────────────────

    /// EIP-191 personal_sign over `message_hex` (`0x`-prefixed hex bytes).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed hex,
    /// [`BindingsError::Wallet`] with `NotUnlocked` if locked.
    pub async fn sign_message(&self, message_hex: String) -> Result<String, BindingsError> {
        let bytes = parse_hex_bytes(&message_hex)?;
        let signer = self
            .wallet
            .current_signer()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?;
        let sig = signer.sign_message(&bytes).await.map_err(|e| {
            tracing::error!(error = ?e, "sign_message failed");
            BindingsError::Wallet {
                kind: WalletErrorKind::Crypto,
            }
        })?;
        Ok(format!(
            "0x{}",
            alloy_primitives::hex::encode(sig.as_bytes())
        ))
    }

    /// EIP-712 sign with caller-supplied `domain_separator` and
    /// `struct_hash` — both 32-byte hex strings (`0x` + 64 hex chars).
    ///
    /// Caller computes the domain separator and struct hash via their
    /// preferred SolStruct mechanism (e.g. `alloy_sol_types::sol!` +
    /// `eip712_signing_hash`).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed hashes,
    /// [`BindingsError::Wallet`] with `NotUnlocked` if locked.
    pub async fn sign_typed_data(
        &self,
        domain_separator_hex: String,
        struct_hash_hex: String,
    ) -> Result<String, BindingsError> {
        let domain = parse_b256(&domain_separator_hex)?;
        let struct_hash = parse_b256(&struct_hash_hex)?;
        // EIP-712 framing: keccak256(0x19 || 0x01 || domain || structHash)
        let mut buf = [0u8; 66];
        buf[0] = 0x19;
        buf[1] = 0x01;
        buf[2..34].copy_from_slice(domain.as_slice());
        buf[34..66].copy_from_slice(struct_hash.as_slice());
        let hash = keccak256(buf);
        let signer = self
            .wallet
            .current_signer()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?;
        let sig = signer.sign_hash(&hash).await.map_err(|e| {
            tracing::error!(error = ?e, "sign_typed_data failed");
            BindingsError::Wallet {
                kind: WalletErrorKind::Crypto,
            }
        })?;
        Ok(format!(
            "0x{}",
            alloy_primitives::hex::encode(sig.as_bytes())
        ))
    }

    // ─── Swap ───────────────────────────────────────────────────

    /// Fetch a swap quote from 0x.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed inputs,
    /// [`BindingsError::Swap`] for HTTP / parse / chain-support failures.
    pub async fn get_swap_quote(
        &self,
        params: SwapQuoteParams,
    ) -> Result<SwapQuote, BindingsError> {
        let core_params = params.into_core()?;
        let quote = self
            .swap_provider
            .get_quote(core_params)
            .await
            .map_err(BindingsError::from)?;
        Ok(quote.into())
    }

    /// Run txguard + gas estimate for a swap quote (does not broadcast).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed quote fields,
    /// [`BindingsError::Swap`] / [`BindingsError::Rpc`] for preview failure.
    pub async fn preview_swap(&self, quote: SwapQuote) -> Result<SwapPreview, BindingsError> {
        let core_quote = quote.into_core()?;
        let provider = self.provider_arc();
        let preview = swap::preview_swap(provider.as_ref(), &core_quote)
            .await
            .map_err(BindingsError::from)?;
        Ok(preview.into())
    }

    /// Sign and broadcast a swap quote. Returns tx hash.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed quote,
    /// [`BindingsError::Swap`] with `Invalid` if signer ≠ quote taker,
    /// [`BindingsError::Send`] for broadcast failure.
    pub async fn execute_swap(&self, quote: SwapQuote) -> Result<String, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let core_quote = quote.into_core()?;
        let signer = self
            .wallet
            .current_signer()
            .await
            .ok_or(BindingsError::Wallet {
                kind: WalletErrorKind::NotUnlocked,
            })?;
        let tx = swap::quote_to_transaction(&core_quote, signer.address())
            .map_err(BindingsError::from)?;
        let provider = self.provider_arc();
        let hash = sign::sign_and_send_transaction_with_signer(
            &signer,
            provider.as_ref(),
            tx,
            core_quote.chain_id,
        )
        .await
        .map_err(BindingsError::from)?;
        Ok(format!("{hash:#x}"))
    }

    // ─── Account operations / delegation (EIP-7702) ─────────────

    /// Delegation state of the wallet account on `chain_id`, fresh from
    /// `eth_getCode` (the chain is the only source of truth — no cache).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Account`] with `UnsupportedChain` for chains
    /// outside the 7702 matrix, [`BindingsError::Wallet`] with
    /// `NotUnlocked` if locked, [`BindingsError::Rpc`] if every RPC
    /// endpoint of the chain fails.
    pub async fn get_delegation_status(
        &self,
        chain_id: u64,
    ) -> Result<DelegationStatusDto, BindingsError> {
        if !delegate::supports_eip7702(chain_id) {
            return Err(DelegationError::UnsupportedChain(chain_id).into());
        }
        let address = self.require_address().await?;
        let provider = self.provider_arc();
        let state = Delegation::new(provider.as_ref())
            .state(chain_id, address)
            .await?;
        Ok(DelegationStatusDto::from_core(chain_id, state))
    }

    /// Authorize the pinned delegate on `chain_id`. Returns the broadcast
    /// transaction hash, or `None` when already delegated (no-op).
    ///
    /// The caller MUST show the delegation consent screen before invoking
    /// this (invariant ADR-001 §5.2.7) — Rust cannot enforce UI flow, the
    /// invariant is tested on the mobile side.
    ///
    /// Success is NEVER inferred from the broadcast: the caller polls
    /// [`get_delegation_status`](Self::get_delegation_status) until the
    /// state changes (ADR-001 §10).
    ///
    /// # Errors
    ///
    /// [`BindingsError::Account`] for a foreign delegation / contract code
    /// at the account / delegate code mismatch / unsupported chain;
    /// [`BindingsError::Wallet`] `NotUnlocked` if locked.
    pub async fn authorize_delegation(
        &self,
        chain_id: u64,
    ) -> Result<Option<String>, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let signer = self.require_signer().await?;
        let provider = self.provider_arc();
        let hash = Delegation::new(provider.as_ref())
            .authorize(&signer, chain_id)
            .await?;
        Ok(hash.map(|h| format!("{h:#x}")))
    }

    /// Revoke the delegation on `chain_id` (authorization to `0x0`).
    /// Works from both `ours` and `foreign` states. Returns the broadcast
    /// transaction hash; poll [`get_delegation_status`](Self::get_delegation_status)
    /// for the actual state change.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Account`] with `NothingToRevoke` when not
    /// delegated; see [`authorize_delegation`](Self::authorize_delegation)
    /// for the rest.
    pub async fn revoke_delegation(&self, chain_id: u64) -> Result<String, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let signer = self.require_signer().await?;
        let provider = self.provider_arc();
        let hash = Delegation::new(provider.as_ref())
            .revoke(&signer, chain_id)
            .await?;
        Ok(format!("{hash:#x}"))
    }

    /// Record and broadcast an operation (EIP-5792 shape). A single call
    /// goes `DirectEoa`; a batch requires an active delegation
    /// (`DirectSelfCall`) or fails with [`BindingsError::Account`]
    /// `PathUnavailable` — never a silent split. Returns as soon as the
    /// transaction hash is known; poll
    /// [`get_operation_status`](Self::get_operation_status) for inclusion.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Encoding`] for malformed call fields,
    /// [`BindingsError::Account`] for policy/delegation failures,
    /// [`BindingsError::Send`] / [`BindingsError::Rpc`] for broadcast
    /// failures, [`BindingsError::Wallet`] `NotUnlocked` if locked.
    pub async fn execute_operation(
        &self,
        chain_id: u64,
        calls: Vec<CallDto>,
    ) -> Result<OperationDto, BindingsError> {
        let _permit = self.op_lock.lock().await;
        let signer = self.require_signer().await?;
        let calls = calls
            .into_iter()
            .map(CallDto::into_core)
            .collect::<Result<Vec<_>, _>>()?;
        let provider = self.provider_arc();
        let op = Executor::new(provider.as_ref(), &self.journal)
            .execute(&signer, chain_id, calls)
            .await?;
        Ok(op.into())
    }

    /// Current status of an operation: journal state, refreshed from the
    /// chain for broadcast-but-unconfirmed entries. `None` for an unknown
    /// id.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] `Storage` on journal failure,
    /// [`BindingsError::Rpc`] if every RPC endpoint of the chain fails.
    pub async fn get_operation_status(
        &self,
        id: String,
    ) -> Result<Option<OperationDto>, BindingsError> {
        let provider = self.provider_arc();
        let op = Executor::new(provider.as_ref(), &self.journal)
            .status(&id)
            .await?;
        Ok(op.map(OperationDto::from))
    }

    // ─── Transaction history ────────────────────────────────────

    /// Recent transactions across all configured chains: the local
    /// operation journal merged with the explorer `txlist` (dedup by tx
    /// hash, journal status wins for `Broadcast`/`Failed`). Only operations
    /// the current wallet sent are taken from the journal.
    ///
    /// # Errors
    ///
    /// [`BindingsError::Wallet`] with `NotUnlocked` if locked or with
    /// `Storage` on journal failure.
    pub async fn get_transaction_history(&self) -> Result<TransactionHistory, BindingsError> {
        const LIMIT: u32 = 20;
        let addr = self.require_address().await?;
        let (provider, explorer) = self.routing_pair();
        let exec = Executor::new(provider.as_ref(), &self.journal);
        // Reconcile broadcast-but-unconfirmed journal entries against on-chain
        // receipts concurrently with the explorer fetch so newly mined transfers
        // transition from "Pending" to confirmed even after leaving ConfirmSendScreen.
        let reconcile = async {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(6), exec.refresh_pending())
                .await;
        };
        let (_, dto) = tokio::join!(
            reconcile,
            explorer.fetch_history(addr, provider.chains(), LIMIT),
        );

        let mut merged = Vec::new();
        for chain in provider.chains() {
            let ops = self.journal.list_by_chain(chain.id, addr, LIMIT)?;
            let explorer_txs: Vec<_> = dto
                .transactions
                .iter()
                .filter(|tx| tx.chain_id == chain.id)
                .cloned()
                .collect();
            merged.extend(history::merge_history(&ops, &explorer_txs, chain, LIMIT));
        }
        // Sort newest-first across all chains; each chain is already capped at
        // `LIMIT` inside `history::merge_history` (no global truncate).
        merged.sort_by_key(|tx| std::cmp::Reverse(tx.timestamp));

        Ok(TransactionHistory {
            transactions: merged
                .into_iter()
                .map(TransactionHistoryEntry::from)
                .collect(),
            errors: dto.errors,
        })
    }
}

/// Bundle returned by `create_wallet_with_mnemonic`.
#[derive(Debug, Clone, uniffi::Record)]
pub struct WalletWithMnemonic {
    /// Wallet metadata.
    pub info: WalletInfo,
    /// One-shot mnemonic phrase (display-only — caller MUST clear).
    pub mnemonic: String,
}

/// Run txguard analysis on raw transaction inputs. Free function — no
/// wallet state required.
///
/// # Errors
///
/// [`BindingsError::Encoding`] for malformed inputs,
/// [`BindingsError::TxGuard`] for parse failure.
#[uniffi::export]
pub fn analyze_transaction(
    to: String,
    data: String,
    value: String,
) -> Result<VerdictDto, BindingsError> {
    let to_addr = parse_address(&to)?;
    let calldata = parse_bytes(&data)?;
    let value_u = parse_u256(&value)?;
    let parsed = txguard::parser::parse(to_addr, &calldata, value_u)?;
    let engine = txguard::rules::RulesEngine::default();
    Ok(engine.analyze(&parsed).into())
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    use alloy_primitives::{Bytes, U256};
    use meros_core::account::{Call, SubmissionPath};
    use meros_core::provider::Chain;

    use super::*;

    fn test_chain(
        id: u64,
        name: &str,
        slug: &'static str,
        rpc_url: String,
        testnet: bool,
    ) -> Chain {
        Chain {
            id,
            name: name.into(),
            rpc_urls: vec![rpc_url],
            explorer_url: format!("https://explorer.example/{slug}"),
            native_symbol: "ETH".into(),
            native_decimals: 18,
            testnet,
            slug,
        }
    }

    fn txlist_json(prefix: &str, timestamps: &[u64], wallet: &str) -> String {
        let items: Vec<serde_json::Value> = timestamps
            .iter()
            .enumerate()
            .map(|(idx, ts)| {
                assert!(*ts < 86_400);
                serde_json::json!({
                    "hash": format!("0x{prefix}{idx:04x}"),
                    "block_number": 200,
                    "timestamp": format!(
                        "1970-01-01T{:02}:{:02}:{:02}.000000Z",
                        ts / 3600,
                        ts % 3600 / 60,
                        ts % 60
                    ),
                    "from": { "hash": wallet },
                    "to": { "hash": "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" },
                    "value": "500000000000000000",
                    "status": "ok"
                })
            })
            .collect();
        serde_json::json!({ "items": items, "next_page_params": null }).to_string()
    }

    async fn spawn_http_mock(
        routes: Arc<HashMap<String, (&'static str, String)>>,
    ) -> (String, Arc<Mutex<Vec<String>>>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind mock server");
        let addr = listener.local_addr().expect("mock local_addr");
        let hits = Arc::new(Mutex::new(Vec::new()));
        let hits_clone = Arc::clone(&hits);

        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let routes = Arc::clone(&routes);
                let hits = Arc::clone(&hits_clone);
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let target = req
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1))
                        .unwrap_or("")
                        .to_string();
                    hits.lock().expect("hits lock").push(target.clone());

                    let path = target.split('?').next().unwrap_or("");
                    let (status_line, body) = routes
                        .get(path)
                        .cloned()
                        .unwrap_or(("404 Not Found", r#"{"error":"not found"}"#.to_string()));
                    let resp = format!(
                        "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        (format!("http://{addr}"), hits)
    }

    /// Balance, history window, and proxy switch user path through `WalletHandle`:
    /// - `get_wallet_balance` sums mainnet (`!testnet`) only, marks `testnet` on `ChainBalance`,
    ///   and records `failed_chain_ids`;
    /// - `get_transaction_history` keeps >20 merged entries across chains (`15 + 15 + 1 = 31`
    ///   sorted newest-first) including local `journal.db` entries on `Arbitrum Sepolia` (`421614`);
    /// - `set_proxy_enabled(true)` switches explorer queries from direct hosts to
    ///   `{proxy_base}/explorer/{slug}/api` while making `0` explorer HTTP calls for `421614`.
    #[tokio::test]
    async fn wallet_handle_balance_history_window_and_proxy_switch() {
        let dir = tempfile::tempdir().expect("tempdir");

        // Pre-create wallet to obtain its deterministic address for explorer fixtures.
        let seed_wallet = WalletService::new(dir.path().to_string_lossy().into_owned());
        let wallet_addr_str = seed_wallet
            .create_wallet(Zeroizing::new("test-password-123".into()))
            .await
            .expect("create seed wallet");
        let wallet_addr = parse_address(&wallet_addr_str).expect("parse wallet address");
        seed_wallet.lock().await;

        // RPC server: Ethereum = 2 ETH, Base = 500, Sepolia = 5 ETH, Arbitrum Sepolia = 1 ETH.
        let mut rpc_routes = HashMap::new();
        rpc_routes.insert(
            "/rpc/eth".into(),
            (
                "200 OK",
                r#"{"jsonrpc":"2.0","id":1,"result":"0x1bc16d674ec80000"}"#.into(),
            ),
        );
        rpc_routes.insert(
            "/rpc/base".into(),
            ("500 Internal Server Error", r#"{"error":"down"}"#.into()),
        );
        rpc_routes.insert(
            "/rpc/sep".into(),
            (
                "200 OK",
                r#"{"jsonrpc":"2.0","id":1,"result":"0x4563918244f40000"}"#.into(),
            ),
        );
        rpc_routes.insert(
            "/rpc/arb-sep".into(),
            (
                "200 OK",
                r#"{"jsonrpc":"2.0","id":1,"result":"0xde0b6b3a7640000"}"#.into(),
            ),
        );
        let (rpc_host, _) = spawn_http_mock(Arc::new(rpc_routes)).await;

        let chains = vec![
            test_chain(
                1,
                "Ethereum",
                "ethereum",
                format!("{rpc_host}/rpc/eth"),
                false,
            ),
            test_chain(8453, "Base", "base", format!("{rpc_host}/rpc/base"), false),
            test_chain(
                11155111,
                "Sepolia",
                "sepolia",
                format!("{rpc_host}/rpc/sep"),
                true,
            ),
            test_chain(
                421614,
                "Arbitrum Sepolia",
                "arbitrum-sepolia",
                format!("{rpc_host}/rpc/arb-sep"),
                true,
            ),
        ];

        let eth_ts: Vec<u64> = (0..15).map(|i| 10_000 + i * 2).collect();
        let base_ts: Vec<u64> = (0..15).map(|i| 10_001 + i * 2).collect();
        let empty_txs = txlist_json("zz", &[], &wallet_addr_str);

        let mut direct_routes = HashMap::new();
        direct_routes.insert(
            format!("/direct/ethereum/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", txlist_json("de", &eth_ts, &wallet_addr_str)),
        );
        direct_routes.insert(
            format!("/direct/base/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", txlist_json("db", &base_ts, &wallet_addr_str)),
        );
        direct_routes.insert(
            format!("/direct/sepolia/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", empty_txs.clone()),
        );
        let (direct_host, direct_hits) = spawn_http_mock(Arc::new(direct_routes)).await;

        let mut proxy_routes = HashMap::new();
        proxy_routes.insert(
            format!("/explorer/ethereum/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", txlist_json("pe", &eth_ts, &wallet_addr_str)),
        );
        proxy_routes.insert(
            format!("/explorer/base/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", txlist_json("pb", &base_ts, &wallet_addr_str)),
        );
        proxy_routes.insert(
            format!("/explorer/sepolia/api/v2/addresses/{wallet_addr_str}/transactions"),
            ("200 OK", empty_txs),
        );
        let (proxy_host, proxy_hits) = spawn_http_mock(Arc::new(proxy_routes)).await;

        let mut direct_urls = HashMap::new();
        direct_urls.insert(1, format!("{direct_host}/direct/ethereum/api"));
        direct_urls.insert(8453, format!("{direct_host}/direct/base/api"));
        direct_urls.insert(11155111, format!("{direct_host}/direct/sepolia/api"));

        let direct_provider = Arc::new(MultiProvider::new(chains.clone()));
        let proxy_provider = Arc::new(MultiProvider::new(chains));
        let direct_explorer = Arc::new(ExplorerClient::with_endpoints(direct_urls.clone(), None));
        let proxy_explorer = Arc::new(ExplorerClient::with_endpoints(
            direct_urls,
            Some(proxy_host),
        ));

        let handle = WalletHandle::new_with_routing(
            dir.path().to_string_lossy().into_owned(),
            (direct_provider, direct_explorer),
            (proxy_provider, proxy_explorer),
        )
        .expect("handle with custom routing");
        handle
            .unlock_wallet("test-password-123".into())
            .await
            .expect("unlock");

        // Record a confirmed local journal operation on Arbitrum Sepolia (421614).
        let op = handle
            .journal
            .insert_draft(
                421614,
                wallet_addr,
                &[Call {
                    to: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
                        .parse()
                        .expect("recipient"),
                    value: U256::from(100_000_000_000_000_000u128),
                    data: Bytes::new(),
                }],
                SubmissionPath::DirectEoa,
            )
            .expect("insert draft");
        let op = handle
            .journal
            .mark_broadcast(
                &op.id,
                "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
                    .parse()
                    .expect("hash"),
            )
            .expect("mark broadcast");
        let _ = handle
            .journal
            .mark_confirmed(&op.id, 300)
            .expect("mark confirmed");

        // 1. Balance excludes testnets (5 + 1 ETH) from total and records failed Base (8453).
        let balance = handle.get_wallet_balance().await.expect("balance");
        assert_eq!(balance.total_wei, "2000000000000000000");
        assert_eq!(balance.approximate_total_formatted, "~2 ETH");
        assert_eq!(balance.failed_chain_ids, vec![8453]);
        assert_eq!(balance.chains.len(), 3);
        assert!(
            !balance
                .chains
                .iter()
                .find(|c| c.chain_id == 1)
                .expect("eth")
                .testnet
        );
        assert!(
            balance
                .chains
                .iter()
                .find(|c| c.chain_id == 11155111)
                .expect("sep")
                .testnet
        );

        // 2. proxy_enabled = false: direct explorer queried, 31 merged txs returned.
        assert!(!handle.is_proxy_enabled().await);
        let direct_history = handle
            .get_transaction_history()
            .await
            .expect("direct history");
        assert!(direct_history.errors.is_empty());
        assert_eq!(
            direct_history.transactions.len(),
            31,
            "15 Ethereum + 15 Base + 1 Arbitrum Sepolia journal entry must survive without global truncate(20)"
        );
        assert!(
            direct_history
                .transactions
                .iter()
                .any(|tx| tx.chain_id == 421614 && tx.tx_hash.starts_with("0xcccc"))
        );
        assert!(
            direct_history
                .transactions
                .windows(2)
                .all(|pair| pair[0].timestamp >= pair[1].timestamp)
        );
        assert_eq!(direct_hits.lock().expect("direct lock").len(), 3);
        assert!(proxy_hits.lock().expect("proxy lock").is_empty());

        // 3. proxy_enabled = true: explorer switches to `/explorer/{slug}/api`, 421614 skipped.
        handle.set_proxy_enabled(true).await;
        assert!(handle.is_proxy_enabled().await);
        let proxy_history = handle
            .get_transaction_history()
            .await
            .expect("proxy history");
        assert!(proxy_history.errors.is_empty());
        assert_eq!(proxy_history.transactions.len(), 31);
        {
            let p_reqs = proxy_hits.lock().expect("proxy lock");
            assert_eq!(p_reqs.len(), 3);
            assert!(
                p_reqs
                    .iter()
                    .any(|r| r.starts_with("/explorer/ethereum/api/v2/addresses/"))
            );
            assert!(
                p_reqs
                    .iter()
                    .any(|r| r.starts_with("/explorer/base/api/v2/addresses/"))
            );
            assert!(
                p_reqs
                    .iter()
                    .any(|r| r.starts_with("/explorer/sepolia/api/v2/addresses/"))
            );
            assert!(!p_reqs.iter().any(|r| r.contains("arbitrum-sepolia")));
        }
        // Direct server received zero new requests after enabling proxy.
        assert_eq!(direct_hits.lock().expect("direct lock").len(), 3);

        // 4. proxy_enabled = false again: toggling back restores direct explorer routing.
        handle.set_proxy_enabled(false).await;
        assert!(!handle.is_proxy_enabled().await);
        let direct_again = handle
            .get_transaction_history()
            .await
            .expect("direct history again");
        assert_eq!(direct_again.transactions.len(), 31);
        assert_eq!(direct_hits.lock().expect("direct lock").len(), 6);
        assert_eq!(proxy_hits.lock().expect("proxy lock").len(), 3);
    }

    /// Exercises the real exported `WalletHandle::new` constructor and
    /// `set_proxy_enabled` without test-only routing branches, proving both RPC and
    /// Blockscout explorer endpoints switch between direct hosts and `rpc.meroswallet.com`.
    #[tokio::test]
    async fn wallet_handle_new_wires_production_direct_and_proxy_clients() {
        let dir = tempfile::tempdir().expect("tempdir");
        let handle = WalletHandle::new(dir.path().to_string_lossy().into_owned())
            .expect("WalletHandle::new");

        // Default mode (`proxy_enabled = false`) routes RPC and Blockscout directly.
        assert!(!handle.is_proxy_enabled().await);
        let (direct_provider, direct_explorer) = handle.routing_pair();
        let eth = direct_provider
            .chains()
            .iter()
            .find(|c| c.id == 1)
            .expect("ethereum");
        let base = direct_provider
            .chains()
            .iter()
            .find(|c| c.id == 8453)
            .expect("base");
        let sepolia = direct_provider
            .chains()
            .iter()
            .find(|c| c.id == 11155111)
            .expect("sepolia");
        let arb_sepolia = direct_provider
            .chains()
            .iter()
            .find(|c| c.id == 421614)
            .expect("arbitrum sepolia");
        assert_eq!(
            eth.primary_rpc(),
            Some("https://ethereum-rpc.publicnode.com")
        );
        assert_eq!(
            direct_explorer.resolve_api_url(eth).as_deref(),
            Some("https://eth.blockscout.com/api")
        );
        assert_eq!(
            direct_explorer.resolve_api_url(sepolia).as_deref(),
            Some("https://eth-sepolia.blockscout.com/api")
        );
        assert!(direct_explorer.resolve_api_url(arb_sepolia).is_none());

        // Enabling proxy (`proxy_enabled = true`) switches both RPC and Blockscout to Cloudflare Worker.
        handle.set_proxy_enabled(true).await;
        assert!(handle.is_proxy_enabled().await);
        let (proxy_provider, proxy_explorer) = handle.routing_pair();
        let proxy_eth = proxy_provider
            .chains()
            .iter()
            .find(|c| c.id == 1)
            .expect("proxy ethereum");
        assert_eq!(
            proxy_eth.primary_rpc(),
            Some("https://rpc.meroswallet.com/rpc/ethereum")
        );
        assert_eq!(
            proxy_explorer.resolve_api_url(eth).as_deref(),
            Some("https://rpc.meroswallet.com/explorer/ethereum/api")
        );
        assert_eq!(
            proxy_explorer.resolve_api_url(base).as_deref(),
            Some("https://rpc.meroswallet.com/explorer/base/api")
        );
        assert_eq!(
            proxy_explorer.resolve_api_url(sepolia).as_deref(),
            Some("https://rpc.meroswallet.com/explorer/sepolia/api")
        );
        assert!(proxy_explorer.resolve_api_url(arb_sepolia).is_none());

        // Disabling proxy (`proxy_enabled = false`) restores direct Blockscout URLs.
        handle.set_proxy_enabled(false).await;
        assert!(!handle.is_proxy_enabled().await);
        let (restored_provider, restored_explorer) = handle.routing_pair();
        let restored_eth = restored_provider
            .chains()
            .iter()
            .find(|c| c.id == 1)
            .expect("restored ethereum");
        assert_eq!(
            restored_eth.primary_rpc(),
            Some("https://ethereum-rpc.publicnode.com")
        );
        assert_eq!(
            restored_explorer.resolve_api_url(eth).as_deref(),
            Some("https://eth.blockscout.com/api")
        );
    }

    const OFFLINE_CHAIN_ID: u64 = 421614;

    /// A handle on one chain whose RPC and explorer are unreachable, so the
    /// history comes from the local journal only.
    fn offline_handle(dir: &tempfile::TempDir) -> Arc<WalletHandle> {
        let chains = vec![test_chain(
            OFFLINE_CHAIN_ID,
            "Arbitrum Sepolia",
            "arbitrum-sepolia",
            "http://127.0.0.1:9/rpc".into(),
            true,
        )];
        let pair = || {
            (
                Arc::new(MultiProvider::new(chains.clone())),
                Arc::new(ExplorerClient::with_endpoints(HashMap::new(), None)),
            )
        };
        WalletHandle::new_with_routing(dir.path().to_string_lossy().into_owned(), pair(), pair())
            .expect("handle")
    }

    /// Journal a confirmed transfer sent from `from`.
    fn record_confirmed_transfer(handle: &WalletHandle, from: &str) {
        let op = handle
            .journal
            .insert_draft(
                OFFLINE_CHAIN_ID,
                parse_address(from).expect("sender"),
                &[Call {
                    to: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
                        .parse()
                        .expect("recipient"),
                    value: U256::from(100_000_000_000_000_000u128),
                    data: Bytes::new(),
                }],
                SubmissionPath::DirectEoa,
            )
            .expect("insert draft");
        handle
            .journal
            .mark_broadcast(
                &op.id,
                "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
                    .parse()
                    .expect("hash"),
            )
            .expect("mark broadcast");
        handle
            .journal
            .mark_confirmed(&op.id, 300)
            .expect("mark confirmed");
    }

    #[tokio::test]
    async fn a_wallet_created_after_a_wipe_sees_no_transfer_of_the_wiped_wallet() {
        let dir = tempfile::tempdir().expect("tempdir");
        let handle = offline_handle(&dir);
        let first = handle
            .create_wallet("test-password-123".into())
            .await
            .expect("create first");
        record_confirmed_transfer(&handle, &first);
        let before = handle.get_transaction_history().await.expect("history 1");
        assert_eq!(
            before.transactions.len(),
            1,
            "precondition: the first wallet sees its own transfer"
        );

        handle.wipe_wallet().await.expect("wipe");
        let second = handle
            .create_wallet("test-password-123".into())
            .await
            .expect("create second");
        assert_ne!(first, second);

        let after = handle.get_transaction_history().await.expect("history 2");
        let foreign: Vec<_> = after
            .transactions
            .iter()
            .map(|tx| format!("from={} direction={}", tx.from, tx.direction))
            .collect();
        assert!(
            foreign.is_empty(),
            "new wallet {second} shows transfers of the wiped wallet {first}: {foreign:?}"
        );
    }

    #[tokio::test]
    async fn an_imported_wallet_sees_no_transfer_of_the_wallet_it_replaced() {
        let dir = tempfile::tempdir().expect("tempdir");
        let handle = offline_handle(&dir);
        let first = handle
            .create_wallet("test-password-123".into())
            .await
            .expect("create first");
        record_confirmed_transfer(&handle, &first);
        handle.lock_wallet().await;

        let imported = handle
            .import_wallet_from_mnemonic(
                "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about".into(),
                "test-password-123".into(),
            )
            .await
            .expect("import");
        record_confirmed_transfer(&handle, &imported);

        let history = handle.get_transaction_history().await.expect("history");
        let senders: Vec<_> = history
            .transactions
            .iter()
            .map(|tx| tx.from.clone())
            .collect();
        assert_eq!(
            senders,
            vec![imported.clone()],
            "only the imported wallet's own transfer, none of {first}"
        );
    }

    #[tokio::test]
    async fn wipe_deletes_the_history_of_the_wiped_wallet() {
        let dir = tempfile::tempdir().expect("tempdir");
        let handle = offline_handle(&dir);
        let wiped = handle
            .create_wallet("test-password-123".into())
            .await
            .expect("create");
        record_confirmed_transfer(&handle, &wiped);
        let sender = parse_address(&wiped).expect("sender");
        assert_eq!(
            handle
                .journal
                .list_by_chain(OFFLINE_CHAIN_ID, sender, 20)
                .expect("list")
                .len(),
            1,
            "precondition: the transfer is journaled"
        );

        handle.wipe_wallet().await.expect("wipe");

        assert!(
            handle
                .journal
                .list_by_chain(OFFLINE_CHAIN_ID, sender, 20)
                .expect("list")
                .is_empty(),
            "the wiped wallet's operations must leave the journal"
        );
        // Reopening the database reads what is on disk, not a cached view.
        let reopened = meros_core::account::journal::Journal::open(dir.path().join("journal.db"))
            .expect("reopen journal");
        assert!(
            reopened
                .list_by_chain(OFFLINE_CHAIN_ID, sender, 20)
                .expect("list")
                .is_empty()
        );
    }
}
