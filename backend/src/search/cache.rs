use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    future::Future,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::sync::OnceCell;

type Key = [u8; 32];
pub(super) fn key(value: &impl serde::Serialize) -> Result<Key, ()> {
    Ok(Sha256::digest(serde_json::to_vec(value).map_err(|_| ())?).into())
}

type Entry<T> = Arc<OnceCell<(Instant, Arc<T>)>>;

// Hash keys only. Hold the queue lock just long enough to select a cell.
// Identical requests share the work. Errors and cancellations leave the
// cell available for a retry, while unrelated keys can load concurrently.
pub(super) struct Cache<T, const N: usize, const SECS: u64 = 60>(Mutex<VecDeque<(Key, Entry<T>)>>);
impl<T, const N: usize, const SECS: u64> Default for Cache<T, N, SECS> {
    fn default() -> Self {
        Self(Mutex::default())
    }
}
impl<T, const N: usize, const SECS: u64> Cache<T, N, SECS> {
    fn cell(&self, key: Key) -> Entry<T> {
        let mut queue = self.0.lock().unwrap();
        let cell = queue
            .iter()
            .position(|(id, _)| *id == key)
            .and_then(|i| queue.remove(i))
            .map(|(_, c)| c)
            .filter(|c| {
                c.get()
                    .is_none_or(|(at, _)| at.elapsed() < Duration::from_secs(SECS))
            })
            .unwrap_or_default();
        if queue.len() >= N {
            queue.pop_front();
        }
        queue.push_back((key, cell.clone()));
        cell
    }

    pub async fn load(
        &self,
        key: Key,
        work: impl Future<Output = Result<T, ()>>,
    ) -> Result<Arc<T>, ()> {
        let cell = self.cell(key);
        let (_, value) = cell
            .get_or_try_init(|| async {
                let value = work.await?;
                Ok::<_, ()>((Instant::now(), Arc::new(value)))
            })
            .await?;
        Ok(value.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn scoped_keys_and_bounded_lifetime() {
        let hashed = |v| key(&serde_json::from_value::<super::super::Query>(v).unwrap()).unwrap();
        let plain = hashed(json!({"q":"words"}));
        for v in [
            json!({"q":"other"}),
            json!({"q":"words","recent":["id"]}),
            json!({"q":"words","newest":true}),
            json!({"q":"words","scope":"Tasks"}),
            json!({"q":"words","filters":{"before":1}}),
            json!({"q":"words","related":true}),
            json!({"q":"words","page":2}),
            json!({"q":"words","pageSize":2}),
        ] {
            assert_ne!(plain, hashed(v));
        }
        let pages = Cache::<u8, 2>::default();
        let old = pages.cell(plain);
        old.set((Instant::now() - Duration::from_secs(61), Arc::new(1)))
            .unwrap();
        let current = pages.cell(plain);
        assert!(!Arc::ptr_eq(&old, &current));
        pages.cell([0; 32]);
        pages.cell([1; 32]);
        assert!(!Arc::ptr_eq(&current, &pages.cell(plain)));
    }
    #[tokio::test]
    async fn simultaneous_misses_share_one_success_and_retry_errors() {
        let calls = std::sync::atomic::AtomicUsize::new(0);
        let cache = Cache::<Vec<f32>, 4>::default();
        let run = || {
            cache.load([1; 32], async {
                calls.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                tokio::task::yield_now().await;
                Ok(vec![0.125])
            })
        };
        let (a, b) = tokio::join!(run(), run());
        assert!(Arc::ptr_eq(&a.unwrap(), &b.unwrap()));
        run().await.unwrap();
        assert_eq!(calls.into_inner(), 1);
        assert!(cache.load([2; 32], async { Err(()) }).await.is_err());
        assert!(cache.load([2; 32], async { Ok(vec![]) }).await.is_ok());
    }
}
