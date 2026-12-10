//! Regression tests guarding CLI examples in the repository `README.md`.

use std::process::Command;

const README_MD: &str = include_str!("../../../README.md");

const README_ANALYZE_TO: &str = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const README_ANALYZE_DATA: &str = "0x095ea7b3000000000000000000000000000000000000000000000000000000000000deadffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";

/// Guards the `meros analyze` example in `README.md` so documentation and CLI/txguard
/// behavior do not drift apart again.
#[test]
fn readme_analyze_unlimited_approval_example() {
    assert!(
        README_MD.contains(README_ANALYZE_DATA),
        "README.md no longer contains the tested `meros analyze` calldata example"
    );

    let output = Command::new(env!("CARGO_BIN_EXE_meros"))
        .args([
            "analyze",
            "--to",
            README_ANALYZE_TO,
            "--data",
            README_ANALYZE_DATA,
        ])
        .output()
        .expect("failed to run meros binary");

    assert_eq!(
        output.status.code(),
        Some(1),
        "expected exit code 1 (warn), got {:?}; stderr: {}",
        output.status.code(),
        String::from_utf8_lossy(&output.stderr)
    );

    let json: serde_json::Value =
        serde_json::from_slice(&output.stdout).expect("meros analyze output is not valid JSON");

    assert_eq!(
        json["transaction"]["action"]["type"],
        serde_json::json!("token_approval"),
        "expected token_approval action, got: {json}"
    );

    let findings = json["verdict"]["findings"]
        .as_array()
        .expect("verdict.findings should be an array");
    assert!(
        findings.iter().any(|f| f["rule"] == "unlimited_approval"),
        "expected unlimited_approval finding, got: {findings:?}"
    );

    assert_eq!(
        json["verdict"]["action"],
        serde_json::json!("warn"),
        "expected verdict.action == warn, got: {json}"
    );
}
