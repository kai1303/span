// macOS has no cgroup limit for an SSH session. Restrict compiler concurrency
// at launch and stop a job if aggregate resident memory crosses the guardrail.
use std::collections::HashSet;
use tokio::{
    process::Command,
    time::{sleep, Duration},
};

fn resident(table: &str, root: u32) -> u64 {
    let rows: Vec<(u32, u32, u64)> = table
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            Some((
                fields.next()?.parse().ok()?,
                fields.next()?.parse().ok()?,
                fields.next()?.parse().ok()?,
            ))
        })
        .collect();
    let mut owned = HashSet::from([root]);
    loop {
        let before = owned.len();
        for &(pid, parent, _) in &rows {
            if owned.contains(&parent) {
                owned.insert(pid);
            }
        }
        if owned.len() == before {
            break;
        }
    }
    rows.iter()
        .filter(|(pid, _, _)| owned.contains(pid))
        .map(|row| row.2)
        .sum()
}

pub(super) async fn monitor() -> &'static str {
    let mut misses = 0;
    loop {
        sleep(Duration::from_secs(2)).await;
        let used = Command::new("/bin/ps")
            .args(["-A", "-o", "pid=,ppid=,rss="])
            .kill_on_drop(true)
            .output()
            .await
            .ok()
            .filter(|o| o.status.success())
            .map(|o| resident(&String::from_utf8_lossy(&o.stdout), std::process::id()))
            .unwrap_or(0);
        if used > 12 * 1024 * 1024 {
            return "Remote worker exceeded its 12 GiB memory budget.";
        }
        if used == 0 {
            misses += 1;
        } else {
            misses = 0;
        }
        if misses >= 3 {
            return "Remote worker could not measure resource usage.";
        }
    }
}

#[test]
fn counts_only_this_worker_and_its_descendants() {
    assert_eq!(resident("5 3 400\n2 1 200\n3 2 300\n4 1 500\n", 2), 900);
}
