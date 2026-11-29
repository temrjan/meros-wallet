//! Multi-chain RPC provider.
//!
//! Connects to multiple EVM chains and provides a unified interface
//! for querying balances, sending transactions, and fetching state.

mod chains;
mod multi;

pub(crate) use chains::default_proxy_base;
pub use chains::{Chain, default_chains};
pub use multi::{ChainBalance, GasFees, MultiProvider, ProviderError, UnifiedBalance, format_wei};
