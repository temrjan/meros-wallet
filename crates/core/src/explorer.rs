//! Block explorer API client — fetches transaction history from Etherscan-compatible APIs.
//!
//! Supports all chains with public Blockscout instances (Ethereum, Arbitrum One,
//! Base, Optimism, zkSync Era, Sepolia).

use std::collections::HashMap;

use alloy_primitives::Address;
use rustok_types::{TransactionDto, TransactionHistoryDto};

use crate::provider::{Chain, default_proxy_base, format_wei};

/// Etherscan-compatible API client for transaction history.
pub struct ExplorerClient {
    http: reqwest::Client,
    direct_urls: HashMap<u64, String>,
    proxy_base: Option<String>,
}

/// Raw transaction from Etherscan API response.
#[derive(serde::Deserialize)]
struct EtherscanTx {
    hash: String,
    #[serde(rename = "blockNumber")]
    block_number: String,
    #[serde(rename = "timeStamp")]
    time_stamp: String,
    from: String,
    to: String,
    value: String,
    #[serde(rename = "isError")]
    is_error: String,
}

/// Etherscan API response envelope.
#[derive(serde::Deserialize)]
struct EtherscanResponse {
    status: String,
    message: String,
    result: serde_json::Value,
}

/// Map chain ID to Blockscout-compatible API base URL.
///
/// Blockscout provides free, API-key-free access with the same response format
/// as Etherscan. Returns `None` for chains without a public Blockscout instance.
#[must_use]
const fn api_url(chain_id: u64) -> Option<&'static str> {
    match chain_id {
        1 => Some("https://eth.blockscout.com/api"),
        42161 => Some("https://arbitrum.blockscout.com/api"),
        8453 => Some("https://base.blockscout.com/api"),
        10 => Some("https://optimism.blockscout.com/api"),
        324 => Some("https://zksync.blockscout.com/api"),
        11155111 => Some("https://eth-sepolia.blockscout.com/api"),
        _ => None,
    }
}

/// Build a full explorer URL for a transaction hash.
fn tx_explorer_url(explorer_base: &str, tx_hash: &str) -> String {
    format!("{explorer_base}/tx/{tx_hash}")
}

/// Compute a human-readable "time ago" string from a Unix timestamp.
#[must_use]
pub fn format_time_ago(timestamp: u64) -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    if now <= timestamp {
        return "just now".into();
    }

    let diff = now - timestamp;
    match diff {
        0..60 => "just now".into(),
        60..3600 => format!("{}m ago", diff / 60),
        3600..86400 => format!("{}h ago", diff / 3600),
        86400..2_592_000 => format!("{}d ago", diff / 86400),
        2_592_000..31_536_000 => format!("{}mo ago", diff / 2_592_000),
        _ => format!("{}y ago", diff / 31_536_000),
    }
}

/// Determine transaction direction relative to the wallet address.
fn direction(from: &str, to: &str, wallet: &str) -> &'static str {
    let from_lower = from.to_lowercase();
    let to_lower = to.to_lowercase();
    let wallet_lower = wallet.to_lowercase();

    if from_lower == wallet_lower && to_lower == wallet_lower {
        "self"
    } else if from_lower == wallet_lower {
        "sent"
    } else {
        "received"
    }
}

/// Default direct Blockscout API base URLs by chain ID.
fn default_direct_urls() -> HashMap<u64, String> {
    [1_u64, 42161, 8453, 10, 324, 11155111]
        .into_iter()
        .filter_map(|id| api_url(id).map(|url| (id, url.to_string())))
        .collect()
}

impl ExplorerClient {
    /// Create a new explorer client querying Blockscout hosts directly.
    #[must_use]
    pub fn new() -> Self {
        Self {
            http: crate::http::build_http_client(),
            direct_urls: default_direct_urls(),
            proxy_base: None,
        }
    }

    /// Create an explorer client routing requests through the default Cloudflare Worker proxy (`R-03`).
    #[must_use]
    pub fn proxy() -> Self {
        Self::with_proxy_base(default_proxy_base())
    }

    /// Create an explorer client routing requests through `{proxy_base}/explorer/{slug}/api`.
    #[must_use]
    pub fn with_proxy_base(proxy_base: impl Into<String>) -> Self {
        Self {
            http: crate::http::build_http_client(),
            direct_urls: default_direct_urls(),
            proxy_base: Some(proxy_base.into()),
        }
    }

    /// Create an explorer client with explicit direct base URLs and optional proxy base.
    #[must_use]
    pub fn with_endpoints(direct_urls: HashMap<u64, String>, proxy_base: Option<String>) -> Self {
        Self {
            http: crate::http::build_http_client(),
            direct_urls,
            proxy_base,
        }
    }

    /// Resolve the effective API base URL for `chain`, or `None` when the chain
    /// has no configured explorer endpoint (such as Arbitrum Sepolia `421614`).
    fn resolve_api_url(&self, chain: &Chain) -> Option<String> {
        let direct = self.direct_urls.get(&chain.id)?;
        match &self.proxy_base {
            Some(base) => Some(format!(
                "{}/explorer/{}/api",
                base.trim_end_matches('/'),
                chain.slug
            )),
            None => Some(direct.clone()),
        }
    }

    /// Fetch transaction history for an address across all supported chains.
    ///
    /// Queries chains in parallel, retaining up to `limit` entries **per chain**
    /// sorted newest-first across all chains (`R-02`). Failed chains are reported
    /// in `errors` without preventing healthy chains from returning.
    pub async fn fetch_history(
        &self,
        address: Address,
        chains: &[Chain],
        limit: u32,
    ) -> TransactionHistoryDto {
        let wallet_str = format!("{address}");

        let futures: Vec<_> = chains
            .iter()
            .filter(|c| self.resolve_api_url(c).is_some())
            .map(|chain| self.fetch_chain_transactions(chain, &wallet_str, limit))
            .collect();

        let results = futures::future::join_all(futures).await;

        let mut all_txs = Vec::new();
        let mut errors = Vec::new();

        for result in results {
            match result {
                Ok(txs) => all_txs.extend(txs),
                Err(e) => {
                    tracing::warn!(error = %e, "explorer fetch failed");
                    errors.push(e);
                }
            }
        }

        // Sort by timestamp descending (most recent first) across all chains;
        // per-chain cap (`limit`) is already applied inside `fetch_chain_transactions` (`R-02`).
        all_txs.sort_by_key(|tx| std::cmp::Reverse(tx.timestamp));

        TransactionHistoryDto {
            transactions: all_txs,
            errors,
        }
    }

    /// Fetch transactions for a single chain from Etherscan-compatible API.
    async fn fetch_chain_transactions(
        &self,
        chain: &Chain,
        wallet: &str,
        limit: u32,
    ) -> Result<Vec<TransactionDto>, String> {
        let base_url = self
            .resolve_api_url(chain)
            .ok_or_else(|| format!("{}: no API support", chain.name))?;

        let url = format!(
            "{base_url}?module=account&action=txlist&address={wallet}&sort=desc&page=1&offset={limit}"
        );

        let response_text = self
            .http
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("{}: {e}", chain.name))?
            .text()
            .await
            .map_err(|e| format!("{}: read body: {e}", chain.name))?;

        let envelope: EtherscanResponse = serde_json::from_str(&response_text)
            .map_err(|e| format!("{}: parse JSON: {e}", chain.name))?;

        // status "0" with "No transactions found" = empty result, not error.
        if envelope.status == "0" {
            if envelope.message.contains("No transactions found") {
                return Ok(Vec::new());
            }
            return Err(format!("{}: {}", chain.name, envelope.message));
        }

        let raw_txs: Vec<EtherscanTx> = serde_json::from_value(envelope.result)
            .map_err(|e| format!("{}: parse txlist: {e}", chain.name))?;

        let mut txs: Vec<TransactionDto> = raw_txs
            .into_iter()
            .map(|tx| self.raw_to_dto(tx, chain, wallet))
            .collect();
        txs.sort_by_key(|tx| std::cmp::Reverse(tx.timestamp));
        txs.truncate(limit as usize);

        Ok(txs)
    }

    /// Convert a raw Etherscan transaction into a `TransactionDto`.
    fn raw_to_dto(&self, tx: EtherscanTx, chain: &Chain, wallet: &str) -> TransactionDto {
        let value_wei = tx.value.parse().unwrap_or(alloy_primitives::U256::ZERO);
        let timestamp = tx.time_stamp.parse::<u64>().unwrap_or(0);
        let block_number = tx.block_number.parse::<u64>().unwrap_or(0);
        let status = if tx.is_error == "0" {
            "confirmed"
        } else {
            "failed"
        };

        TransactionDto {
            tx_hash: tx.hash.clone(),
            chain_id: chain.id,
            chain_name: chain.name.clone(),
            from: tx.from.clone(),
            to: tx.to.clone(),
            value_formatted: format!(
                "{} {}",
                format_wei(value_wei, chain.native_decimals),
                chain.native_symbol
            ),
            timestamp,
            time_ago: format_time_ago(timestamp),
            direction: direction(&tx.from, &tx.to, wallet).into(),
            status: status.into(),
            block_number,
            explorer_url: tx_explorer_url(&chain.explorer_url, &tx.hash),
        }
    }
}

impl Default for ExplorerClient {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_url_known_chains() {
        assert!(api_url(1).is_some());
        assert!(api_url(42161).is_some());
        assert!(api_url(8453).is_some());
        assert!(api_url(10).is_some());
        assert_eq!(api_url(324), Some("https://zksync.blockscout.com/api"));
        assert!(api_url(11155111).is_some());
    }

    #[test]
    fn api_url_unknown_chain() {
        assert!(api_url(421614).is_none());
        assert!(api_url(999999).is_none());
    }

    #[test]
    fn tx_url_format() {
        let url = tx_explorer_url("https://etherscan.io", "0xabc123");
        assert_eq!(url, "https://etherscan.io/tx/0xabc123");
    }

    #[test]
    fn time_ago_just_now() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        assert_eq!(format_time_ago(now), "just now");
        // Future timestamp.
        assert_eq!(format_time_ago(now + 1000), "just now");
    }

    #[test]
    fn time_ago_minutes() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        assert_eq!(format_time_ago(now - 120), "2m ago");
        assert_eq!(format_time_ago(now - 3599), "59m ago");
    }

    #[test]
    fn time_ago_hours() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        assert_eq!(format_time_ago(now - 3600), "1h ago");
        assert_eq!(format_time_ago(now - 7200), "2h ago");
    }

    #[test]
    fn time_ago_days() {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        assert_eq!(format_time_ago(now - 86400), "1d ago");
        assert_eq!(format_time_ago(now - 86400 * 7), "7d ago");
    }

    #[test]
    fn direction_sent() {
        assert_eq!(direction("0xAAA", "0xBBB", "0xaaa"), "sent");
    }

    #[test]
    fn direction_received() {
        assert_eq!(direction("0xBBB", "0xAAA", "0xaaa"), "received");
    }

    #[test]
    fn direction_self_transfer() {
        assert_eq!(direction("0xAAA", "0xaaa", "0xAAA"), "self");
    }

    fn sample_chain(id: u64, name: &str, slug: &'static str, testnet: bool) -> Chain {
        Chain {
            id,
            name: name.into(),
            rpc_urls: vec![],
            explorer_url: format!("https://explorer.example/{slug}"),
            native_symbol: "ETH".into(),
            native_decimals: 18,
            testnet,
            slug,
        }
    }

    fn build_txlist_envelope(prefix: &str, timestamps: &[u64]) -> String {
        let items: Vec<serde_json::Value> = timestamps
            .iter()
            .enumerate()
            .map(|(idx, ts)| {
                serde_json::json!({
                    "hash": format!("0x{prefix}{idx:04x}"),
                    "blockNumber": "100",
                    "timeStamp": ts.to_string(),
                    "from": "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
                    "to": "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
                    "value": "1000000000000000000",
                    "isError": "0"
                })
            })
            .collect();
        serde_json::json!({
            "status": "1",
            "message": "OK",
            "result": items,
        })
        .to_string()
    }

    async fn spawn_mock_explorer_server(
        routes: std::sync::Arc<HashMap<String, String>>,
    ) -> (String, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind mock explorer");
        let addr = listener.local_addr().expect("mock explorer local_addr");
        let recorded = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let recorded_clone = std::sync::Arc::clone(&recorded);

        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let routes = std::sync::Arc::clone(&routes);
                let recorded = std::sync::Arc::clone(&recorded_clone);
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
                    recorded.lock().expect("recorded lock").push(target.clone());

                    let path = target.split('?').next().unwrap_or("");
                    let (status_line, body) = match routes.get(path) {
                        Some(body) => ("200 OK", body.clone()),
                        None => ("404 Not Found", r#"{"error":"not found"}"#.to_string()),
                    };
                    let resp = format!(
                        "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.shutdown().await;
                });
            }
        });

        (format!("http://{addr}"), recorded)
    }

    /// `R-02`: 15 entries on chain A and 15 entries on chain B both survive (30 total,
    /// sorted newest-first), while a single chain returning 25 entries is capped at 20.
    #[tokio::test]
    async fn r02_fetch_history_retains_per_chain_window_without_global_truncation() {
        let eth_ts: Vec<u64> = (0..15).map(|i| 1_000 + i * 2).collect();
        let base_ts: Vec<u64> = (0..15).map(|i| 1_001 + i * 2).collect();
        let over_limit_ts: Vec<u64> = (1..=25).collect();

        let mut map = HashMap::new();
        map.insert("/eth/api".into(), build_txlist_envelope("ee", &eth_ts));
        map.insert("/base/api".into(), build_txlist_envelope("bb", &base_ts));
        map.insert(
            "/arb/api".into(),
            build_txlist_envelope("aa", &over_limit_ts),
        );
        let (host, _) = spawn_mock_explorer_server(std::sync::Arc::new(map)).await;

        let mut direct_urls = HashMap::new();
        direct_urls.insert(1, format!("{host}/eth/api"));
        direct_urls.insert(8453, format!("{host}/base/api"));
        direct_urls.insert(42161, format!("{host}/arb/api"));
        let client = ExplorerClient::with_endpoints(direct_urls, None);

        let wallet: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
            .parse()
            .expect("valid address");
        let two_chains = vec![
            sample_chain(1, "Ethereum", "ethereum", false),
            sample_chain(8453, "Base", "base", false),
        ];

        let history = client.fetch_history(wallet, &two_chains, 20).await;
        assert!(history.errors.is_empty());
        assert_eq!(
            history.transactions.len(),
            30,
            "15 Ethereum + 15 Base transactions must not be truncated to 20"
        );
        assert_eq!(
            history
                .transactions
                .iter()
                .filter(|tx| tx.chain_id == 1)
                .count(),
            15
        );
        assert_eq!(
            history
                .transactions
                .iter()
                .filter(|tx| tx.chain_id == 8453)
                .count(),
            15
        );
        assert!(
            history
                .transactions
                .windows(2)
                .all(|pair| pair[0].timestamp >= pair[1].timestamp),
            "merged cross-chain transactions must be sorted newest-first"
        );

        let single_chain = vec![sample_chain(42161, "Arbitrum One", "arbitrum", false)];
        let single_history = client.fetch_history(wallet, &single_chain, 20).await;
        assert!(single_history.errors.is_empty());
        assert_eq!(single_history.transactions.len(), 20);
        assert_eq!(single_history.transactions.first().unwrap().timestamp, 25);
        assert_eq!(single_history.transactions.last().unwrap().timestamp, 6);
    }

    /// `R-03`: direct mode hits direct Blockscout URLs, proxy mode hits
    /// `/explorer/{slug}/api?module=account&action=txlist...`, and `421614` makes `0` HTTP requests.
    #[tokio::test]
    async fn r03_fetch_history_switches_direct_vs_proxy_url_and_skips_421614() {
        let mut direct_routes = HashMap::new();
        direct_routes.insert(
            "/direct/eth/api".into(),
            build_txlist_envelope("dd", &[500]),
        );
        direct_routes.insert(
            "/direct/sep/api".into(),
            build_txlist_envelope("ds", &[600]),
        );
        let (direct_host, direct_hits) =
            spawn_mock_explorer_server(std::sync::Arc::new(direct_routes)).await;

        let mut proxy_routes = HashMap::new();
        proxy_routes.insert(
            "/explorer/ethereum/api".into(),
            build_txlist_envelope("pe", &[700]),
        );
        proxy_routes.insert(
            "/explorer/sepolia/api".into(),
            build_txlist_envelope("ps", &[800]),
        );
        let (proxy_host, proxy_hits) =
            spawn_mock_explorer_server(std::sync::Arc::new(proxy_routes)).await;

        let mut direct_urls = HashMap::new();
        direct_urls.insert(1, format!("{direct_host}/direct/eth/api"));
        direct_urls.insert(11155111, format!("{direct_host}/direct/sep/api"));

        let chains = vec![
            sample_chain(1, "Ethereum", "ethereum", false),
            sample_chain(11155111, "Sepolia", "sepolia", true),
            sample_chain(421614, "Arbitrum Sepolia", "arbitrum-sepolia", true),
        ];
        let wallet: Address = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
            .parse()
            .expect("valid address");

        // 1. Direct mode (`proxy_enabled = false`)
        let direct_client = ExplorerClient::with_endpoints(direct_urls.clone(), None);
        let direct_dto = direct_client.fetch_history(wallet, &chains, 20).await;
        assert!(direct_dto.errors.is_empty());
        assert_eq!(direct_dto.transactions.len(), 2);
        {
            let d_reqs = direct_hits.lock().expect("direct lock");
            assert_eq!(d_reqs.len(), 2);
            assert!(
                d_reqs.iter().any(|r| r.starts_with(
                    "/direct/eth/api?module=account&action=txlist&address=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266&sort=desc&page=1&offset=20"
                ))
            );
            assert!(
                d_reqs.iter().any(|r| r.starts_with(
                    "/direct/sep/api?module=account&action=txlist&address=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266&sort=desc&page=1&offset=20"
                ))
            );
            assert!(proxy_hits.lock().expect("proxy lock").is_empty());
        }

        // 2. Proxy mode (`proxy_enabled = true`)
        let proxy_client =
            ExplorerClient::with_endpoints(direct_urls, Some(format!("{proxy_host}/")));
        let proxy_dto = proxy_client.fetch_history(wallet, &chains, 20).await;
        assert!(proxy_dto.errors.is_empty());
        assert_eq!(proxy_dto.transactions.len(), 2);
        {
            let p_reqs = proxy_hits.lock().expect("proxy lock");
            assert_eq!(p_reqs.len(), 2);
            assert!(
                p_reqs.iter().any(|r| r.starts_with(
                    "/explorer/ethereum/api?module=account&action=txlist&address=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266&sort=desc&page=1&offset=20"
                ))
            );
            assert!(
                p_reqs.iter().any(|r| r.starts_with(
                    "/explorer/sepolia/api?module=account&action=txlist&address=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266&sort=desc&page=1&offset=20"
                ))
            );
            // Direct server received zero additional requests, and 421614 made zero requests.
            assert_eq!(direct_hits.lock().expect("direct lock").len(), 2);
        }

        // 3. Default proxy constructor resolves `https://rpc.rustokwallet.com/explorer/{slug}/api`
        //    for supported chains and `None` for Arbitrum Sepolia (421614).
        let default_proxy = ExplorerClient::proxy();
        assert_eq!(
            default_proxy
                .resolve_api_url(&sample_chain(1, "Ethereum", "ethereum", false))
                .as_deref(),
            Some("https://rpc.rustokwallet.com/explorer/ethereum/api")
        );
        assert!(
            default_proxy
                .resolve_api_url(&sample_chain(
                    421614,
                    "Arbitrum Sepolia",
                    "arbitrum-sepolia",
                    true
                ))
                .is_none()
        );
    }
}
