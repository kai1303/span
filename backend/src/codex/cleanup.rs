use rustix::process::{getpgid, kill_process_group, Pid, Signal};
use std::{collections::HashSet, process::Command};

// The CLI launches commands in their own process groups. Capture their ancestry
// before sending turn/interrupt, which can detach them from the app-server.
pub fn stop_commands(root: u32) {
    let Ok(output) = Command::new("/bin/ps")
        .args(["-ax", "-o", "pid=,ppid=,pgid="])
        .env_clear()
        .output()
    else {
        return;
    };
    if !output.status.success() {
        return;
    }
    for leader in command_groups(root, &String::from_utf8_lossy(&output.stdout)) {
        let Some(pid) = Pid::from_raw(leader as i32) else {
            continue;
        };
        if getpgid(Some(pid)) == Ok(pid) {
            let _ = kill_process_group(pid, Signal::KILL);
        }
    }
}

fn command_groups(root: u32, rows: &str) -> HashSet<u32> {
    let processes: Vec<_> = rows
        .lines()
        .filter_map(|row| {
            let mut parts = row.split_whitespace().map(|n| n.parse::<u32>().ok());
            Some((parts.next()??, parts.next()??, parts.next()??))
        })
        .collect();
    let mut owned = HashSet::from([root]);
    let mut groups = HashSet::new();
    loop {
        let count = owned.len();
        for &(pid, parent, group) in &processes {
            if pid > 1 && owned.contains(&parent) && owned.insert(pid) && pid == group {
                groups.insert(pid);
            }
        }
        if count == owned.len() {
            return groups;
        }
    }
}

#[test]
fn excludes_sibling_sessions_shared_and_inherited_groups() {
    let rows = "29 28 29\n23 22 23\n24 23 23\n22 20 20\n20 1 20\n28 1 28\n30 24 30\n";
    assert_eq!(command_groups(20, rows), HashSet::from([23, 30]));
}
