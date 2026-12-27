use super::engine::{Failure, Result};
use super::oauth::Access;
use security_framework::os::macos::keychain::SecKeychain;
use security_framework::os::macos::passwords::find_generic_password;
use security_framework::passwords::{delete_generic_password, set_generic_password};
use std::sync::Mutex;

const SERVICE: &str = "local.workspace-em.google-calendar";

// The login Keychain interaction policy is shared. Keep every vault call inside
// the same critical section, with no async work or network I/O under the lock.
static INTERACTION: Mutex<()> = Mutex::new(());

fn with_access<T>(access: Access, operation: impl FnOnce() -> Result<T>) -> Result<T> {
    let _lock = INTERACTION.lock().map_err(|_| Failure::Keychain)?;
    let _quiet = if matches!(access, Access::Scheduled)
        && SecKeychain::user_interaction_allowed().map_err(|_| Failure::Keychain)?
    {
        Some(SecKeychain::disable_user_interaction().map_err(|_| Failure::Keychain)?)
    } else {
        None
    };
    operation()
}

pub(super) fn load(id: &str, access: Access) -> Result<String> {
    with_access(access, || {
        let (bytes, _) = find_generic_password(None, SERVICE, id).map_err(|_| Failure::Keychain)?;
        String::from_utf8(bytes.to_vec()).map_err(|_| Failure::Keychain)
    })
}

pub(super) fn save(id: &str, key: &str) -> Result<()> {
    with_access(Access::Manual, || {
        set_generic_password(SERVICE, id, key.as_bytes()).map_err(|_| Failure::Keychain)
    })
}

pub(super) fn delete(id: &str) -> Result<()> {
    with_access(Access::Manual, || {
        match delete_generic_password(SERVICE, id) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == -25300 => Ok(()),
            _ => Err(Failure::Keychain),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scheduled_reads_never_prompt_and_restore_policy_after_failure() {
        let before = SecKeychain::user_interaction_allowed().unwrap();
        let result = with_access(Access::Scheduled, || {
            assert!(!SecKeychain::user_interaction_allowed().unwrap());
            Err::<(), _>(Failure::Keychain)
        });
        assert_eq!(result, Err(Failure::Keychain));
        assert_eq!(SecKeychain::user_interaction_allowed().unwrap(), before);
        with_access(Access::Manual, || {
            assert_eq!(SecKeychain::user_interaction_allowed().unwrap(), before);
            Ok(())
        })
        .unwrap();
    }
}
