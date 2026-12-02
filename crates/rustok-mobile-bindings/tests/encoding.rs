//! Integration tests — hex/decimal parser edge cases at the FFI boundary.
//!
//! Validates that parser helpers (`parse_address`, `parse_u256`,
//! `parse_bytes`, `parse_b256`, `parse_hex_bytes` used internally by
//! `analyze_transaction` and signing methods) handle:
//! - Empty strings
//! - Missing `0x` prefix
//! - Mixed-case Address (EIP-55 checksum: accepted only when it matches)
//! - All-lowercase and all-uppercase Address
//! - Decimal U256 boundary values

use rustok_mobile_bindings::{BindingsError, EncodingErrorKind, VerdictDto, analyze_transaction};

/// The eight test cases of the EIP-55 specification
/// (<https://eips.ethereum.org/EIPS/eip-55>, "Test Cases"): two whose
/// checksum is all upper case, two all lower case, four mixed case.
const EIP55_SPEC_VECTORS: [&str; 8] = [
    "0x52908400098527886E0F7030069857D2E4169EE7",
    "0x8617E340B3D01FA5F11F306F4090FD50E238070D",
    "0xde709f2102306220921060314715629080e2fb77",
    "0x27b1fdb04752bbc536007a920d24acb045561c26",
    "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
    "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
    "0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB",
    "0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb",
];

/// Checksummed mixed-case addresses: the four mixed-case spec vectors plus
/// two well-known mainnet addresses.
const MIXED_CASE_CHECKSUMMED: [&str; 6] = [
    "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
    "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359",
    "0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB",
    "0xD1220A0cf47c7B9Be7A2E6BA89F429762e7b9aDb",
    "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
    "0xa46cc63eBF4Bd77888AA327837d20b23A63a56B5",
];

fn analyze_to(to: &str) -> Result<VerdictDto, BindingsError> {
    analyze_transaction(to.into(), "0x".into(), "0".into())
}

const fn is_address_encoding_error(result: &Result<VerdictDto, BindingsError>) -> bool {
    matches!(
        result,
        Err(BindingsError::Encoding {
            kind: EncodingErrorKind::Address
        })
    )
}

/// `addr` with the letter case of its first (`last == false`) or last
/// (`last == true`) hex letter swapped; the `0x` prefix is left alone.
fn flip_letter_case(addr: &str, last: bool) -> String {
    let mut bytes = addr.as_bytes().to_vec();
    let mut letters = (2..bytes.len()).filter(|&i| bytes[i].is_ascii_alphabetic());
    let i = if last {
        letters.next_back()
    } else {
        letters.next()
    }
    .expect("address has a hex letter");
    bytes[i] ^= 0x20;
    String::from_utf8(bytes).expect("ascii")
}

#[test]
fn analyze_accepts_eip55_spec_vectors_and_known_checksummed_addresses() {
    for addr in EIP55_SPEC_VECTORS.iter().chain(&MIXED_CASE_CHECKSUMMED) {
        assert!(analyze_to(addr).is_ok(), "{addr} must be accepted");
    }
}

#[test]
fn analyze_rejects_mixed_case_address_with_one_flipped_letter() {
    // The checksum fixes the case of every letter, so one swapped letter
    // makes a checksummed address invalid. In an all-caps or all-lowercase
    // spec vector the swap makes the digits mixed case, which then has to
    // match the checksum and does not.
    for addr in EIP55_SPEC_VECTORS.iter().chain(&MIXED_CASE_CHECKSUMMED) {
        for last in [false, true] {
            let broken = flip_letter_case(addr, last);
            assert!(
                is_address_encoding_error(&analyze_to(&broken)),
                "{broken} (from {addr}) must be refused as an address encoding error"
            );
        }
    }
}

#[test]
fn analyze_accepts_all_lowercase_and_all_uppercase_digits() {
    for addr in EIP55_SPEC_VECTORS.iter().chain(&MIXED_CASE_CHECKSUMMED) {
        let digits = &addr[2..];
        let lower = format!("0x{}", digits.to_ascii_lowercase());
        let upper = format!("0x{}", digits.to_ascii_uppercase());
        assert!(analyze_to(&lower).is_ok(), "{lower} must be accepted");
        assert!(analyze_to(&upper).is_ok(), "{upper} must be accepted");
    }
}

#[test]
fn analyze_checks_the_checksum_of_mixed_case_digits_without_0x_prefix() {
    for addr in MIXED_CASE_CHECKSUMMED {
        let bare = &addr[2..];
        assert!(analyze_to(bare).is_ok(), "{bare} must be accepted");
        let broken = flip_letter_case(addr, true);
        let broken_bare = &broken[2..];
        assert!(
            is_address_encoding_error(&analyze_to(broken_bare)),
            "{broken_bare} must be refused as an address encoding error"
        );
    }
}

#[tokio::test]
async fn analyze_accepts_eip55_mixed_case_address() {
    let verdict = analyze_transaction(
        "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045".into(),
        "0x".into(),
        "0".into(),
    )
    .expect("EIP-55 mixed case must parse");
    assert_eq!(verdict.findings.len(), 0);
}

#[tokio::test]
async fn analyze_accepts_lowercase_address() {
    let verdict = analyze_transaction(
        "0xd8da6bf26964af9d7eed9e03e53415d37aa96045".into(),
        "0x".into(),
        "0".into(),
    )
    .expect("lowercase address must parse");
    assert_eq!(verdict.findings.len(), 0);
}

#[tokio::test]
async fn analyze_accepts_address_without_0x_prefix() {
    // alloy's `Address::FromStr` accepts both `0x`-prefixed and bare hex.
    // Document this permissive parsing — `parse_address` does not enforce
    // prefix presence, only valid 20-byte hex (and the EIP-55 checksum when
    // the digits are in mixed case).
    let verdict = analyze_transaction(
        "d8da6bf26964af9d7eed9e03e53415d37aa96045".into(),
        "0x".into(),
        "0".into(),
    )
    .expect("bare 20-byte hex must parse");
    assert_eq!(verdict.findings.len(), 0);
}

#[tokio::test]
async fn analyze_rejects_address_wrong_length() {
    let err = analyze_transaction("0xdeadbeef".into(), "0x".into(), "0".into()).unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Address
        }
    ));
}

#[tokio::test]
async fn analyze_rejects_empty_address() {
    let err = analyze_transaction("".into(), "0x".into(), "0".into()).unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Address
        }
    ));
}

#[tokio::test]
async fn analyze_accepts_zero_value() {
    let verdict = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        "0".into(),
    )
    .expect("zero value must parse");
    let _ = verdict.action;
}

#[tokio::test]
async fn analyze_accepts_max_u256_value() {
    let max_u256 = "115792089237316195423570985008687907853269984665640564039457584007913129639935"
        .to_string();
    let verdict = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        max_u256,
    )
    .expect("max U256 decimal must parse");
    let _ = verdict.action;
}

#[tokio::test]
async fn analyze_rejects_u256_overflow() {
    // One above U256::MAX.
    let overflow = "115792089237316195423570985008687907853269984665640564039457584007913129639936"
        .to_string();
    let err = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        overflow,
    )
    .unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Amount
        }
    ));
}

#[tokio::test]
async fn analyze_rejects_negative_amount() {
    let err = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        "-1".into(),
    )
    .unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Amount
        }
    ));
}

#[tokio::test]
async fn analyze_rejects_hex_amount() {
    // Plan: amounts are decimal strings only. Hex amount must fail.
    let err = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        "0xff".into(),
    )
    .unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Amount
        }
    ));
}

#[tokio::test]
async fn analyze_accepts_empty_calldata_as_native_transfer() {
    let verdict = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0x".into(),
        "1".into(),
    )
    .expect("empty calldata = native transfer");
    let _ = verdict.action;
}

#[tokio::test]
async fn analyze_rejects_odd_length_hex_calldata() {
    let err = analyze_transaction(
        "0x0000000000000000000000000000000000000001".into(),
        "0xabc".into(),
        "0".into(),
    )
    .unwrap_err();
    assert!(matches!(
        err,
        BindingsError::Encoding {
            kind: EncodingErrorKind::Calldata
        }
    ));
}
