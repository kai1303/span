use super::{transport::REJECTED, Result, ThreadGuard, Transport, UNSAFE_SESSION};
use serde_json::{json, Value};
use std::collections::BTreeSet;
use tokio::time::{timeout, Duration};

pub(crate) fn valid_worker_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 160
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

// A fast discard can race Turn::drop's three-second interrupt. Only wait
// for that teardown, never queue behind a live chat.
pub(super) async fn reserve_archive(id: &str) -> Option<ThreadGuard> {
    let lock = super::thread_lock(id).await;
    let draining = lock.interrupting.load(std::sync::atomic::Ordering::Acquire);
    timeout(Duration::from_secs(4), super::acquire(lock, !draining))
        .await
        .ok()?
        .ok()
}

impl Transport {
    // Try live reuse first. Never repeat a possibly successful fork after a
    // transport failure, or retry a response that fails session verification.
    pub(super) async fn reopen_worker(
        &mut self,
        method: &str,
        start: Value,
        id: &str,
    ) -> Result<Value> {
        match self.request(5, method, start.clone()).await {
            Err(REJECTED) => (),
            result => return result,
        }
        let reply = self
            .lifecycle(20, "thread/unarchive", json!({"threadId":id}))
            .await?
            .ok_or(REJECTED)?;
        if !reply["thread"].is_null() && reply["thread"]["id"] != id {
            return Err(UNSAFE_SESSION);
        }
        self.request(24, method, start).await
    }

    pub(super) async fn name_worker(&mut self, id: &str, name: &str) -> Result<()> {
        self.lifecycle(21, "thread/name/set", json!({"threadId":id,"name":name}))
            .await?;
        Ok(())
    }

    pub(super) async fn group_worker(&mut self, thread: &Value, id: &str) -> Result<()> {
        // Missing section metadata is not evidence that a thread is unsectioned.
        if thread.get("section") != Some(&Value::Null)
            || thread["pinned"] == true
            || thread["isPinned"] == true
            || !thread["pinnedAt"].is_null()
        {
            return Ok(());
        }
        let Some(list) = self.lifecycle(22, "threadSection/list", json!({})).await? else {
            return Ok(());
        };
        if let Some(section) = factory_section(&list) {
            self.lifecycle(
                23,
                "thread/section/move",
                json!({"threadId":id,"sectionId":section}),
            )
            .await?;
        }
        Ok(())
    }

    pub(super) async fn archive(&mut self, ids: BTreeSet<String>) -> Result<()> {
        self.initialize().await?;
        for (request, id) in (2..).zip(ids) {
            let Some(_guard) = reserve_archive(&id).await else {
                eprintln!("Factory: skipped archiving a busy Codex worker");
                continue;
            };
            self.lifecycle(request, "thread/archive", json!({"threadId":id}))
                .await?;
        }
        Ok(())
    }
}

fn factory_section(list: &Value) -> Option<&str> {
    if !list["nextCursor"].is_null() {
        return None;
    }
    let sections = match (list.get("data"), list.get("sections")) {
        (Some(rows), None) | (None, Some(rows)) => rows.as_array()?,
        _ => return None,
    };
    let mut target = None;
    for section in sections {
        if section["name"].as_str()? == "Software Factory" {
            let id = section["id"].as_str()?;
            let invalid = id.is_empty() || id.trim() != id || id.contains(char::is_control);
            if target.is_some() || invalid {
                return None;
            }
            target = Some(id);
        }
    }
    target
}

// Never hold up persistence, queue promotion or a delivered branch for housekeeping.
pub(crate) fn archive_workers(ids: BTreeSet<String>) {
    if ids.is_empty() {
        return;
    }
    tokio::spawn(async move {
        let archive = async { Transport::spawn(None, false)?.archive(ids).await };
        if !matches!(timeout(Duration::from_secs(30), archive).await, Ok(Ok(()))) {
            eprintln!("Factory: Codex worker archival incomplete");
        }
    });
}

#[tokio::test]
async fn rejected_turn_start_leaves_a_verified_fork_receipt_without_archiving() {
    use super::{reserve_thread, running, FactoryThread, WorkerOpening};

    let parent = "repair-source";
    let child = "repair-fork";
    let opening = WorkerOpening::default();
    let mut cli = Transport::fake(&[
        json!({"id":5,"result":{"thread":{"id":child,"forkedFromId":parent},
            "approvalPolicy":"never","modelProvider":"openai",
            "sandbox":{"type":"readOnly","networkAccess":false}}}),
        json!({"id":6,"result":{"data":[]}}),
        json!({"id":21,"result":{}}),
        json!({"id":7,"error":{"message":"Rejected"}}),
    ]);
    cli.opening = Some(opening.clone());
    let guard = reserve_thread(parent, true).await.unwrap();
    let (id, guard) = cli
        .open_thread(
            json!({"sandbox":"read-only"}),
            Some(&FactoryThread::Fork(parent.into())),
            Some("Factory · Task · Coding · Repair 1"),
            std::path::Path::new("/fixture"),
            false,
            Some(guard),
        )
        .await
        .unwrap();
    assert_eq!(cli.requests().len(), 3);
    let mut turn = running::Turn::new(cli, id, "fixture".into(), None, guard);
    assert!(matches!(
        turn.start(7, &json!([]), None).await,
        Err(REJECTED)
    ));
    drop(turn);
    assert_eq!(opening.get().map(String::as_str), Some(child));
}
