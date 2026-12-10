//! Block explorer API client — fetches transaction history from the Blockscout
//! REST API (`/api/v2/addresses/{address}/transactions`).
//!
//! Supports all chains with public Blockscout instances (Ethereum, Arbitrum One,
//! Base, Optimism, zkSync Era, Sepolia).
//!
//! The older Etherscan-compatible route (`/api?module=account&action=txlist`)
//! is not used: without an API key Blockscout answers it with HTTP 429 after
//! 10 requests (response header `x-ratelimit-limit: 10`, measured 2026-12-10),
//! while the REST route allowed 180 in the same measurement.

use std::collections::HashMap;

use alloy_primitives::Address;
use meros_types::{TransactionDto, TransactionHistoryDto};

use crate::provider::{Chain, default_proxy_base, format_wei};

/// Blockscout REST API client for transaction history.
pub struct ExplorerClient {
    http: reqwest::Client,
    direct_urls: HashMap<u64, String>,
    proxy_base: Option<String>,
}

/// One side of a transaction in the Blockscout REST response.
#[derive(serde::Deserialize)]
struct BlockscoutAddress {
    hash: String,
}

/// Raw transaction from the Blockscout REST response. Fields a pending
/// transaction lacks are optional; such entries are skipped.
#[derive(serde::Deserialize)]
struct BlockscoutTx {
    hash: String,
    block_number: Option<u64>,
    timestamp: Option<String>,
    from: BlockscoutAddress,
    /// `null` for a contract creation.
    to: Option<BlockscoutAddress>,
    value: String,
    /// `"ok"`, `"error"`, or `null` while pending.
    status: Option<String>,
}

/// Blockscout REST response: one page of transactions, newest first.
#[derive(serde::Deserialize)]
struct BlockscoutPage {
    items: Vec<BlockscoutTx>,
}

/// Blockscout REST error body (`{"message": "..."}`).
#[derive(serde::Deserialize)]
struct BlockscoutError {
    message: String,
}

/// Parse a UTC RFC 3339 timestamp (`2026-12-09T06:55:36.000000Z`) into Unix
/// seconds. Returns `None` for any other shape.
fn parse_utc_timestamp(text: &str) -> Option<u64> {
    let text = text.strip_suffix('Z')?;
    let (date, time) = text.split_once('T')?;
    let mut date = date.split('-');
    let year: i64 = date.next()?.parse().ok()?;
    let month: i64 = date.next()?.parse().ok()?;
    let day: i64 = date.next()?.parse().ok()?;
    let time = time.split('.').next()?;
    let mut time = time.split(':');
    let hour: i64 = time.next()?.parse().ok()?;
    let minute: i64 = time.next()?.parse().ok()?;
    let second: i64 = time.next()?.parse().ok()?;
    if date.next().is_some()
        || time.next().is_some()
        || !(1..=12).contains(&month)
        || !(1..=31).contains(&day)
        || !(0..24).contains(&hour)
        || !(0..60).contains(&minute)
        || !(0..=60).contains(&second)
    {
        return None;
    }
    // Days since 1970-01-01 for a proleptic Gregorian date (civil-from-days
    // inverse, Howard Hinnant's `days_from_civil`).
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let year_of_era = y.rem_euclid(400);
    let month_index = (month + 9) % 12;
    let day_of_year = (153 * month_index + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let days = era * 146_097 + day_of_era - 719_468;
    u64::try_from(days * 86_400 + hour * 3_600 + minute * 60 + second).ok()
}

/// Map chain ID to Blockscout-compatible API base URL.
///
/// The transactions route is appended to this base (`{base}/v2/addresses/...`).
/// Returns `None` for chains without a public Blockscout instance.
#[must_use]
const fn api_url(chain_id: u64) -> Option<&'static str> {
    match chain_id {
        1 => Some("https://eth.blockscout.com/api"),
        42161 => Some("https://arbitrum.blockscout.com/api"),
        8453 => Some("https://base.blockscout.com/api"),
        // `optimism.blockscout.com` answers 301 to this host (measured 2026-12-10).
        10 => Some("https://explorer.optimism.io/api"),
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

    /// Create an explorer client routing requests through the default Cloudflare Worker proxy.
    #[must_use]
    pub fn proxy() -> Self {
        Self {
            http: crate::http::build_http_client(),
            direct_urls: default_direct_urls(),
            proxy_base: Some(default_proxy_base().into()),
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
    #[must_use]
    pub fn resolve_api_url(&self, chain: &Chain) -> Option<String> {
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
    /// sorted newest-first across all chains. Failed chains are reported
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
        // per-chain cap (`limit`) is already applied inside `fetch_chain_transactions`.
        all_txs.sort_by_key(|tx| std::cmp::Reverse(tx.timestamp));

        TransactionHistoryDto {
            transactions: all_txs,
            errors,
        }
    }

    /// Fetch the newest transactions of `wallet` on a single chain.
    async fn fetch_chain_transactions(
        &self,
        chain: &Chain,
        wallet: &str,
        limit: u32,
    ) -> Result<Vec<TransactionDto>, String> {
        let base_url = self
            .resolve_api_url(chain)
            .ok_or_else(|| format!("{}: no API support", chain.name))?;

        // One page (50 entries, newest first) covers every `limit` in use.
        let url = format!("{base_url}/v2/addresses/{wallet}/transactions");

        let response = self
            .http
            .get(&url)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|e| format!("{}: {e}", chain.name))?;
        let http_status = response.status();
        let response_text = response
            .text()
            .await
            .map_err(|e| format!("{}: read body: {e}", chain.name))?;

        if !http_status.is_success() {
            // Prefer the explorer's own message; a non-JSON body (such as a
            // bot-challenge page) is reported by its status code only.
            let detail = serde_json::from_str::<BlockscoutError>(&response_text)
                .map(|e| e.message)
                .unwrap_or_else(|_| format!("HTTP {}", http_status.as_u16()));
            return Err(format!("{}: {detail}", chain.name));
        }

        let page: BlockscoutPage = serde_json::from_str(&response_text)
            .map_err(|e| format!("{}: parse JSON: {e}", chain.name))?;

        // Pending transactions (no block yet) are skipped: the wallet tracks
        // its own pending sends in the journal, and they carry no timestamp.
        let mut txs: Vec<TransactionDto> = page
            .items
            .into_iter()
            .filter(|tx| tx.block_number.is_some() && tx.status.is_some())
            .map(|tx| self.raw_to_dto(tx, chain, wallet))
            .collect();
        txs.sort_by_key(|tx| std::cmp::Reverse(tx.timestamp));
        txs.truncate(limit as usize);

        Ok(txs)
    }

    /// Convert a raw Blockscout transaction into a `TransactionDto`.
    fn raw_to_dto(&self, tx: BlockscoutTx, chain: &Chain, wallet: &str) -> TransactionDto {
        let value_wei = tx.value.parse().unwrap_or(alloy_primitives::U256::ZERO);
        let timestamp = tx
            .timestamp
            .as_deref()
            .and_then(parse_utc_timestamp)
            .unwrap_or(0);
        let status = if tx.status.as_deref() == Some("ok") {
            "confirmed"
        } else {
            "failed"
        };
        let to = tx.to.map(|a| a.hash).unwrap_or_default();

        TransactionDto {
            tx_hash: tx.hash.clone(),
            chain_id: chain.id,
            chain_name: chain.name.clone(),
            value_formatted: format!(
                "{} {}",
                format_wei(value_wei, chain.native_decimals),
                chain.native_symbol
            ),
            timestamp,
            time_ago: format_time_ago(timestamp),
            direction: direction(&tx.from.hash, &to, wallet).into(),
            from: tx.from.hash,
            to,
            status: status.into(),
            block_number: tx.block_number.unwrap_or(0),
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

    const WALLET: &str = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

    /// Mock route of the transactions endpoint under `base` (such as `/eth/api`).
    fn tx_route(base: &str) -> String {
        format!("{base}/v2/addresses/{WALLET}/transactions")
    }

    /// Unix seconds (below one day) as the explorer's timestamp text.
    fn utc_timestamp(ts: u64) -> String {
        assert!(ts < 86_400);
        format!(
            "1970-01-01T{:02}:{:02}:{:02}.000000Z",
            ts / 3600,
            ts % 3600 / 60,
            ts % 60
        )
    }

    #[test]
    fn parses_utc_timestamps() {
        assert_eq!(parse_utc_timestamp("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            parse_utc_timestamp("2026-12-09T06:55:36.000000Z"),
            Some(1_796_799_336)
        );
        assert_eq!(
            parse_utc_timestamp("2024-02-29T23:59:59.5Z"),
            Some(1_709_251_199)
        );
        assert_eq!(parse_utc_timestamp("2026-12-09T06:55:36+01:00"), None);
        assert_eq!(parse_utc_timestamp("2026-13-09T06:55:36Z"), None);
        assert_eq!(parse_utc_timestamp("not a date"), None);
    }

    fn build_txlist_envelope(prefix: &str, timestamps: &[u64]) -> String {
        let items: Vec<serde_json::Value> = timestamps
            .iter()
            .enumerate()
            .map(|(idx, ts)| {
                serde_json::json!({
                    "hash": format!("0x{prefix}{idx:04x}"),
                    "block_number": 100,
                    "timestamp": utc_timestamp(*ts),
                    "from": { "hash": "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" },
                    "to": { "hash": "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" },
                    "value": "1000000000000000000",
                    "status": "ok"
                })
            })
            .collect();
        serde_json::json!({ "items": items, "next_page_params": null }).to_string()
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

    /// 15 entries on chain A and 15 entries on chain B both survive (30 total,
    /// sorted newest-first), while a single chain returning 25 entries is capped at 20.
    #[tokio::test]
    async fn fetch_history_retains_per_chain_window_without_global_truncation() {
        let eth_ts: Vec<u64> = (0..15).map(|i| 1_000 + i * 2).collect();
        let base_ts: Vec<u64> = (0..15).map(|i| 1_001 + i * 2).collect();
        let over_limit_ts: Vec<u64> = (1..=25).collect();

        let mut map = HashMap::new();
        map.insert(tx_route("/eth/api"), build_txlist_envelope("ee", &eth_ts));
        map.insert(tx_route("/base/api"), build_txlist_envelope("bb", &base_ts));
        map.insert(
            tx_route("/arb/api"),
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

    /// Direct mode hits direct Blockscout URLs, proxy mode hits
    /// `/explorer/{slug}/api/v2/addresses/{address}/transactions`, and `421614` makes `0` HTTP requests.
    #[tokio::test]
    async fn fetch_history_switches_direct_vs_proxy_url_and_skips_421614() {
        let mut direct_routes = HashMap::new();
        direct_routes.insert(
            tx_route("/direct/eth/api"),
            build_txlist_envelope("dd", &[500]),
        );
        direct_routes.insert(
            tx_route("/direct/sep/api"),
            build_txlist_envelope("ds", &[600]),
        );
        let (direct_host, direct_hits) =
            spawn_mock_explorer_server(std::sync::Arc::new(direct_routes)).await;

        let mut proxy_routes = HashMap::new();
        proxy_routes.insert(
            tx_route("/explorer/ethereum/api"),
            build_txlist_envelope("pe", &[700]),
        );
        proxy_routes.insert(
            tx_route("/explorer/sepolia/api"),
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
            assert!(d_reqs.iter().any(|r| r == &tx_route("/direct/eth/api")));
            assert!(d_reqs.iter().any(|r| r == &tx_route("/direct/sep/api")));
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
                p_reqs
                    .iter()
                    .any(|r| r == &tx_route("/explorer/ethereum/api"))
            );
            assert!(
                p_reqs
                    .iter()
                    .any(|r| r == &tx_route("/explorer/sepolia/api"))
            );
            // Direct server received zero additional requests, and 421614 made zero requests.
            assert_eq!(direct_hits.lock().expect("direct lock").len(), 2);
        }

        // 3. Default proxy constructor resolves `https://rpc.meroswallet.com/explorer/{slug}/api`
        //    for supported chains and `None` for Arbitrum Sepolia (421614).
        let default_proxy = ExplorerClient::proxy();
        assert_eq!(
            default_proxy
                .resolve_api_url(&sample_chain(1, "Ethereum", "ethereum", false))
                .as_deref(),
            Some("https://rpc.meroswallet.com/explorer/ethereum/api")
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
