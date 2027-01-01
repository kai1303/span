use super::{provision, verification::Id, Check};
use rustix::process::{kill_process_group, Pid, Signal};
use std::{
    io::Read,
    os::unix::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
    time::{Duration, Instant},
};

#[derive(Debug)]
pub(super) enum Failure {
    Test,
    Transient,
    Stop(&'static str),
}

impl From<&'static str> for Failure {
    fn from(message: &'static str) -> Self {
        Self::Stop(message)
    }
}

// Only a reported failing test can ask Coding for a fix. A nonzero exit
// alone can mean that the sandbox, runner or dependencies were unavailable.
fn setup(log: &str) -> bool {
    log.lines().any(|line| {
        let line = line.trim();
        // TAP, Node's spec reporter and libtest print arbitrary test names.
        // Inspect diagnostics separately, including a TAP timeout verdict.
        if line.starts_with("not ok ") {
            return line.ends_with(" - timed out");
        }
        if line.starts_with("ok ")
            || line.starts_with("# Subtest:")
            || line.starts_with(['✔', '✖'])
            || line.ends_with(" ... ok")
            || line.ends_with(" ... FAILED")
        {
            return false;
        }
        setup_diagnostic(line)
    })
}

fn setup_diagnostic(line: &str) -> bool {
    let text = line.to_ascii_lowercase();
    [
        "operation not permitted",
        "permission denied",
        "eperm",
        "eacces",
        "enoent",
        "cannot find module",
        "cannot find package",
        "cannot find name 'require'",
        "failed to load config",
        "cannot find type",
        "cannot find crate",
        "command failed to spawn",
        "unable to load",
        "err_dlopen_failed",
        "missing dependency",
        "module_not_found",
        "command not found",
        "missing script",
        "no tests found",
        "timed out",
        "out of memory",
        "enospc",
        "network is unreachable",
        "econnrefused",
        "enotfound",
        "sandbox-exec",
        "no matching package",
        "failed to download",
        "failed to get `",
        "could not find",
        "no such file or directory",
        "library not loaded",
        "could not resolve import",
        "cannot find type definition",
        "failed to resolve import",
        "could not resolve dependency",
        "requires rustc",
        "checksum for `",
        "failed to verify the checksum of",
        "dependency checksum mismatch",
        "checksum mismatch for package",
        "eintegrity",
        "lock file",
        "lockfile",
        "offline mode",
        "failed to run custom build command",
        "not found in",
        "error ts2307",
        "error ts2688",
        "linking with",
    ]
    .iter()
    .any(|s| text.contains(s))
}

fn test_failure(log: &str) -> bool {
    if setup(log) {
        return false;
    }
    let text = log.to_ascii_lowercase();
    text.lines().any(|line| {
        let line = line.trim();
        line.starts_with("not ok ")
            || line.contains("assertionerror")
            || line.contains("err_assertion")
            || ["ℹ fail ", "# fail "].iter().any(|key| {
                line.strip_prefix(key)
                    .is_some_and(|n| n.parse::<usize>().is_ok_and(|n| n > 0))
            })
            || (line.starts_with("tests:")
                || line.starts_with("tests ")
                || line.contains(" failing"))
                && line
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .windows(2)
                    .any(|w| {
                        w[0].parse::<u32>().is_ok_and(|n| n > 0)
                            && matches!(w[1].trim_matches(','), "failed" | "failing")
                    })
    })
}

pub(super) fn run(
    root: &Path,
    check: Check,
    cancel: &tokio::sync::watch::Receiver<bool>,
    logs: &mut String,
) -> Result<String, Failure> {
    let args = match check {
        Check::Node => &["node", "--test"][..],
        Check::Npm => &["npm", "test"][..],
        Check::Patch | Check::Auto => return Err("No test selected.".into()),
    };
    let result = execute(root, root, args, None, cancel, logs).map(|_| ());
    match result {
        Err(Failure::Transient) => return Err("Test sandbox temporarily unavailable.".into()),
        other => other?,
    }
    if check == Check::Node
        && logs
            .lines()
            .any(|s| matches!(s.trim(), "ℹ tests 0" | "# tests 0"))
    {
        return Err("Node did not discover any tests.".into());
    }
    Ok(format!(
        "Git patch check and {} passed.\n{}",
        args.join(" "),
        logs
    ))
}

const SETUP: &str = "Check the offline toolchain, permissions, lockfiles and SPAN_FACTORY_DEPS bundle. No automatic repair for an inconclusive exit.";
pub(super) const TIMEOUT: &str =
    "Check timed out. Inspect the suite or provision a faster offline runner.";
pub(super) const CANCEL: &str = "Verification cancelled.";

#[derive(Default)]
struct Summary {
    passed: bool,
    zero_pass: bool,
    failed: bool,
    setup: bool,
    diagnostic: bool,
    rust_source_pending: bool,
    design_pending: Vec<String>,
    integration: std::collections::BTreeSet<String>,
}

// A successful command can still have skipped every test. Use the same
// reporter rules as Autonomous before accepting a delegated test run.
pub(super) fn passed_tests(log: &str, id: Id) -> bool {
    let mut summary = Summary::default();
    for line in log.lines() {
        summary.observe(line, Some(id));
    }
    summary.classify(Some(id), Some(0)).is_ok()
}

impl Summary {
    fn observe(&mut self, line: &str, id: Option<Id>) {
        let line = line.trim();
        if !self.design_pending.is_empty() {
            let passed = line
                .strip_prefix("✔ ")
                .and_then(|s| s.rsplit_once(" (").map(|(title, _)| title))
                .or_else(|| {
                    line.strip_prefix("ok ")
                        .and_then(|s| s.split_once(" - "))
                        .filter(|(n, _)| n.parse::<usize>().is_ok())
                        .map(|(_, title)| title)
                });
            if let Some(title) = passed {
                self.design_pending.retain(|t| t != title);
            }
        }
        // Titles are arbitrary text, not diagnostics or suite totals.
        if line.starts_with("# Subtest:") || line.starts_with("ok ") || line.starts_with(['✔', '✓'])
        {
            return;
        }
        self.setup |= setup(line);
        if matches!(id, Some(Id::Cargo | Id::Backend)) {
            if let Some(name) = line
                .strip_prefix("test ")
                .and_then(|s| s.strip_suffix(" ... ok"))
                .and_then(|s| s.rsplit("::").next())
                .filter(|n| {
                    n.starts_with("integration_")
                        && n.len() <= 200
                        && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                })
            {
                if self.integration.len() < 1024 {
                    self.integration.insert(name.into());
                }
            }
            // Syntax errors such as an empty character literal have no E-code.
            // Only route a rustc diagnostic followed by a local source location
            // into repair. A generic Cargo failure remains inconclusive.
            if self.rust_source_pending && line.strip_prefix("--> ").is_some_and(|location| {
                let mut parts = location.rsplitn(3, ':');
                matches!((parts.next(), parts.next(), parts.next()), (Some(column), Some(row), Some(path))
                    if positive(column) && positive(row) && path.ends_with(".rs")
                    && !path.contains("..") && (path.starts_with("src/") || path.starts_with("backend/src/")))
            }) {
                self.failed = true;
            }
            self.rust_source_pending = line.starts_with("error: ");
            // Cargo may print several zero-test binaries and doc-tests after a real suite.
            self.passed |= line
                .strip_prefix("test result: ok. ")
                .and_then(|s| s.split_once(" passed;"))
                .is_some_and(|(n, _)| positive(n));
            self.failed |= line.starts_with("test result: FAILED.") || line.starts_with("error[E");
        } else {
            self.failed |= test_failure(line);
            self.zero_pass |= matches!(line, "# pass 0" | "ℹ pass 0");
            self.passed |= ["# pass ", "ℹ pass "]
                .iter()
                .any(|prefix| line.strip_prefix(prefix).is_some_and(positive));
            // TAP comments are not generic npm reporter totals.
            let counts = line
                .trim_start_matches("Tests:")
                .trim_start_matches("Tests ")
                .trim();
            self.passed |= !line.starts_with('#')
                && counts.split([',', '·', '|']).any(|part| {
                    let mut words = part.split_whitespace();
                    words.next().is_some_and(positive)
                        && matches!(words.next(), Some("passed" | "passing"))
                });
        }
        self.diagnostic |= line.contains("error TS") || line.contains("SyntaxError:");
    }

    fn classify(&self, id: Option<Id>, code: Option<i32>) -> Result<(), Failure> {
        if code != Some(0) {
            if !self.setup
                && (self.failed && matches!(code, Some(1 | 101))
                    || self.diagnostic && matches!(id, Some(Id::Build | Id::Typecheck)))
            {
                return Err(Failure::Test);
            }
            return Err(SETUP.into());
        }
        if matches!(
            id,
            Some(Id::Node | Id::Npm | Id::Design | Id::Cargo | Id::Backend)
        ) {
            if self.failed {
                return Err(
                    "Inconsistent test output. Inspect failed tests and runner exit status.".into(),
                );
            }
            if self.zero_pass || !self.passed {
                return Err("No passing tests reported. Check discovery, skipped tests and reporter totals.".into());
            }
        }
        Ok(())
    }
}

fn positive(n: &str) -> bool {
    n.parse::<usize>().is_ok_and(|n| n > 0)
}

#[cfg(test)]
fn capture(output: impl Read, id: Option<Id>) -> std::io::Result<(String, Summary)> {
    capture_results(output, id, Vec::new())
}

fn capture_results(
    mut output: impl Read,
    id: Option<Id>,
    design_pending: Vec<String>,
) -> std::io::Result<(String, Summary)> {
    let mut summary = Summary {
        design_pending,
        ..Default::default()
    };
    let mut tail = Vec::new();
    let mut line = Vec::new();
    let mut buf = [0; 4096];
    loop {
        let n = output.read(&mut buf)?;
        for &byte in &buf[..n] {
            if byte == b'\n' {
                summary.observe(&String::from_utf8_lossy(&line), id);
                line.clear();
            } else if line.len() < 8192 {
                line.push(byte);
            }
        }
        if n == 0 {
            summary.observe(&String::from_utf8_lossy(&line), id);
            break;
        }
        tail.extend_from_slice(&buf[..n]);
        if tail.len() > 4096 {
            tail.drain(..tail.len() - 4096);
        }
    }
    Ok((String::from_utf8_lossy(&tail).into_owned(), summary))
}

// Require a positive reporter line from each included design suite. If
// coverage cannot be established, the scheduler runs Design on its own.
fn design_titles(root: &Path) -> Option<Vec<String>> {
    let mut names = Vec::new();
    for file in super::verification::DESIGN {
        let path = root.join("source").join(file);
        if !path.is_file() {
            continue;
        }
        if path.metadata().ok()?.len() > 256 * 1024 {
            return None;
        }
        let source = std::fs::read_to_string(path).ok()?;
        let title = source
            .lines()
            .find_map(|s| s.strip_prefix("test('")?.split_once("',").map(|v| v.0))?;
        if title.is_empty() || title.len() > 250 || names.iter().any(|n| n == title) {
            return None;
        }
        names.push(title.to_owned());
    }
    (!names.is_empty()).then_some(names)
}

pub(super) fn execute(
    root: &Path,
    repo: &Path,
    args: &[&str],
    id: Option<Id>,
    cancel: &tokio::sync::watch::Receiver<bool>,
    logs: &mut String,
) -> Result<(bool, std::collections::BTreeSet<String>), Failure> {
    let titles = if matches!(id, Some(Id::Npm | Id::Node)) {
        design_titles(root)
    } else {
        None
    };
    let tracked = titles.is_some();
    if *cancel.borrow() {
        return Err(CANCEL.into());
    }
    let home = tempfile::tempdir().map_err(|_| "Cannot prepare the check environment.")?;
    let (output, writer) = std::io::pipe().map_err(|_| "Cannot create test output pipe.")?;
    let codex = crate::agents::codex_executable(provision::PATH.as_ref())
        .ok_or("Cannot find the Codex test sandbox.")?;
    let cargo = matches!(id, Some(Id::Cargo | Id::Backend));
    let scratch = if id.is_some() {
        root.join("home")
    } else {
        root.to_owned()
    };
    let mut cmd = Command::new(codex);
    cmd.env_clear()
        .env("CODEX_HOME", home.path())
        .env("OPENSSL_CONF", "/dev/null")
        .env("HOME", &scratch)
        .env("TMPDIR", &scratch)
        .env("CARGO_HOME", &scratch)
        .env("CARGO_NET_OFFLINE", "true")
        .env("CARGO_TERM_COLOR", "never")
        .env("NO_COLOR", "1")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("CI", "true")
        .env("npm_config_offline", "true");
    if super::remote::on_worker() {
        cmd.env("CARGO_BUILD_JOBS", "6")
            .env("RUST_TEST_THREADS", "6")
            .env("RAYON_NUM_THREADS", "6")
            .env("GOMAXPROCS", "6");
    }
    provision::sandbox(&mut cmd, repo, cargo)?;
    cmd.arg(root).arg("--");
    if id.is_some() {
        // Fixed shell program, no interpolation. Keep .codex, HOME and temporary
        // build products out of the staged source and out of host configuration.
        cmd.args(["/bin/sh", "-c", r#"cd source && exec "$@""#, "check"]);
    }
    let mut child = cmd
        .args(args)
        .current_dir(root)
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(writer.try_clone().map_err(|_| SETUP)?)
        .stderr(writer)
        .spawn()
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::WouldBlock | std::io::ErrorKind::Interrupted => Failure::Transient,
            _ => Failure::Stop("Cannot start the Codex test sandbox."),
        })?;
    drop(cmd);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(capture_results(output, id, titles.unwrap_or_default()));
    });
    let start = Instant::now();
    let limit = Duration::from_secs(match (id, cargo) {
        (None, _) => 180,
        (_, true) => 900,
        _ => 300,
    });
    let result = loop {
        if *cancel.borrow() || id.is_some() && cancel.has_changed().is_err() {
            break Err(CANCEL);
        }
        if start.elapsed() >= limit {
            break Err(TIMEOUT);
        }
        match child.try_wait() {
            Ok(Some(s)) => break Ok(s.code()),
            Ok(None) => std::thread::sleep(Duration::from_millis(80)),
            Err(_) => break Err(SETUP),
        }
    };
    if let Some(pid) = Pid::from_raw(child.id() as i32) {
        let _ = kill_process_group(pid, Signal::KILL);
    }
    let _ = child.wait();
    let code = result?;
    let (text, summary) = rx
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| SETUP)?
        .map_err(|_| SETUP)?;
    *logs = text;
    summary.classify(id, code)?;
    Ok((
        tracked && summary.design_pending.is_empty(),
        summary.integration,
    ))
}

#[test]
fn integration_requires_a_positive_cargo_line_even_before_the_log_tail() {
    let log=format!("test a::integration_route ... ok\ntest a::integration_skipped ... ignored\ntest a::integration_error ... FAILED\ntest a::unit ... ok\n{}", "x".repeat(5000));
    let (tail, summary) = capture(log.as_bytes(), Some(Id::Backend)).unwrap();
    assert!(!tail.contains("integration_route"));
    assert_eq!(
        summary.integration,
        std::collections::BTreeSet::from(["integration_route".into()])
    );
    assert!(capture(log.as_bytes(), Some(Id::Npm))
        .unwrap()
        .1
        .integration
        .is_empty());
}

#[test]
fn combined_suite_needs_a_positive_result_for_every_design_file() {
    let mut summary = Summary {
        design_pending: vec!["Architecture".into(), "Gallery".into()],
        ..Default::default()
    };
    for line in [
        "ok 1 - Architecture",
        "# ok 2 - Gallery",
        "ok 2 - Gallery # SKIP",
        "✔ Gallery other (2 ms)",
    ] {
        summary.observe(line, Some(Id::Npm));
    }
    assert_eq!(summary.design_pending, ["Gallery"]);
    summary.observe("✔ Gallery (2 ms)", Some(Id::Npm));
    assert!(summary.design_pending.is_empty());
}

#[test]
fn tap_comments_cannot_supply_a_pass() {
    for id in [Id::Node, Id::Npm, Id::Design] {
        for log in [
            "# log, 1 passed\n# tests 1\n# pass 0\n# skipped 1",
            "# pass 1\n# pass 0\n# fail 0",
            "# debug | 2 passing",
        ] {
            let (_, summary) = capture(log.as_bytes(), Some(id)).unwrap();
            assert!(matches!(
                summary.classify(Some(id), Some(0)),
                Err(Failure::Stop(_))
            ));
        }
    }
}

#[test]
fn tap_titles_are_not_assertion_failures() {
    let id = Some(Id::Node);
    let title = "# Subtest: handles AssertionError";
    let pass = format!("{title}\nok 1 - handles AssertionError\n# pass 1\n# fail 0");
    let (_, summary) = capture(pass.as_bytes(), id).unwrap();
    assert!(summary.classify(id, Some(0)).is_ok());

    let fail = format!("{title}\nnot ok 1 - handles AssertionError\nAssertionError\n# fail 1");
    let (_, summary) = capture(fail.as_bytes(), id).unwrap();
    assert!(matches!(summary.classify(id, Some(1)), Err(Failure::Test)));
}

#[test]
fn checksum_assertions_repair_but_dependency_integrity_errors_stop() {
    let tap = "# Subtest: checksum matches\nnot ok 1 - checksum matches\nAssertionError\n# fail 1";
    let classify = |log: &str| {
        let (_, summary) = capture(log.as_bytes(), Some(Id::Node)).unwrap();
        summary.classify(Some(Id::Node), Some(1))
    };
    assert!(matches!(classify(tap), Err(Failure::Test)));
    let title = tap.replace("checksum matches", "dependency checksum mismatch");
    assert!(matches!(classify(&title), Err(Failure::Test)));
    let broken = format!("error: dependency checksum mismatch\n{tap}");
    assert!(matches!(classify(&broken), Err(Failure::Stop(_))));
}

#[test]
fn classify_assertions_separately_from_environment_and_unknown_exits() {
    for log in [
        "ℹ fail 2",
        "not ok 1 - basic",
        "# fail 1",
        "error: AssertionError: 2 != 3",
        "Tests: 1 failed, 2 passed",
        "2 failing",
    ] {
        assert!(test_failure(log), "{log}");
    }
    for log in [
        "",
        "unknown",
        "ℹ fail 0",
        "node: command not found",
        "not ok 1\nError: Cannot find module abc",
        "EPERM\nℹ fail 1",
        "AssertionError: operation not permitted",
        "not ok 1 - timed out",
    ] {
        assert!(!test_failure(log), "{log}");
    }
}

#[test]
fn aggregate_real_cargo_suites_before_truncated_doc_test_output() {
    let log = format!(
        "test result: ok. 14 passed; 0 failed; 0 ignored\n{}\ntest result: ok. 0 passed; 0 failed",
        "a".repeat(9000)
    );
    let (tail, summary) = capture(log.as_bytes(), Some(Id::Cargo)).unwrap();
    assert!(tail.len() <= 4096 && !tail.contains("14 passed"));
    assert!(summary.classify(Some(Id::Cargo), Some(0)).is_ok());
}

#[test]
fn skip_only_empty_and_setup_failures_stop_instead_of_repair() {
    for (id, code, text) in [
        (Id::Backend, 0, "test result: ok. 0 passed; 0 failed"),
        (Id::Node, 0, "# tests 0\n# pass 0"),
        (Id::Npm, 0, "ℹ tests 2\nℹ pass 0\nℹ skipped 2"),
        (Id::Npm, 0, "completed"),
        (Id::Npm, 1, "Cannot find module vite\n# fail 2"),
        (Id::Cargo, 101, "error: failed to download dependency"),
        (
            Id::Backend,
            101,
            "error: permission denied\n --> src/lib.rs:12:9",
        ),
        (
            Id::Backend,
            101,
            "error: missing item\n --> /tmp/vendor/src/lib.rs:12:9",
        ),
        (Id::Typecheck, 2, "error TS2307: Cannot find module"),
    ] {
        let (_, summary) = capture(text.as_bytes(), Some(id)).unwrap();
        assert!(matches!(
            summary.classify(Some(id), Some(code)),
            Err(Failure::Stop(_))
        ));
    }
    for (id, code, text) in [
        (Id::Node, 1, "not ok 1 - wrong value"),
        (Id::Cargo, 101, "test result: FAILED. 0 passed; 2 failed"),
        (Id::Backend, 101, "error: empty character literal\n  --> src/factory/remote_limits.rs:74:71\nerror: could not compile package"),
        (Id::Typecheck, 2, "file.ts(1,1): error TS2322: wrong type"),
    ] {
        let (_, summary) = capture(text.as_bytes(), Some(id)).unwrap();
        assert!(matches!(
            summary.classify(Some(id), Some(code)),
            Err(Failure::Test)
        ));
    }
}
