use anyhow::{Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
#[cfg(not(test))]
#[path = "airplane/native.rs"]
mod native;
#[cfg(test)]
#[path = "airplane/tests.rs"]
mod tests;
#[path = "airplane/transaction.rs"]
mod transaction;

const SOURCE: &str = "windows-system-radio-1";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub enabled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub revision: Option<String>,
    pub current: Option<Snapshot>,
    pub error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub expected_revision: String,
    pub enabled: bool,
}

#[derive(Default)]
pub struct Controller {
    operation: Mutex<()>,
}

trait Io {
    fn current(&self) -> Result<bool>;
    fn set(&self, enabled: bool) -> Result<()>;
    fn observed(&self, enabled: bool, permit: &mut dyn FnMut() -> Result<()>) -> Result<()>;
}

fn digest(value: &impl Serialize) -> Result<String> {
    use sha2::{Digest, Sha256};
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}

fn revision(enabled: bool) -> Result<String> {
    digest(&(SOURCE, enabled))
}

fn profile(current: Result<bool>) -> Result<Profile> {
    Ok(match current {
        Ok(enabled) => Profile {
            revision: Some(revision(enabled)?),
            current: Some(Snapshot { enabled }),
            error: None,
        },
        Err(error) => Profile {
            revision: None,
            current: None,
            error: Some(format!("{error:#}")),
        },
    })
}

impl Controller {
    pub fn read(&self) -> Result<Profile> {
        profile(self.with_io(|io| io.current()))
    }

    pub(crate) fn hotkey_identity(&self) -> Result<String> {
        self.with_io(|io| {
            io.current()?;
            digest(&SOURCE)
        })
    }

    pub fn apply(&self, request: &Request) -> Result<()> {
        self.with_io(|io| {
            let before = io.current()?;
            if revision(before)? != request.expected_revision {
                bail!("飞行模式预览已变化，请重新确认");
            }
            transaction::apply(io, before, request.enabled, || Ok(()))
        })
    }

    pub(crate) fn toggle(
        &self,
        expected: &str,
        mut permit: impl FnMut() -> Result<()>,
    ) -> Result<bool> {
        if digest(&SOURCE)? != expected {
            bail!("飞行模式接管来源已变化，请重新确认");
        }
        self.with_io(|io| {
            permit()?;
            let before = io.current()?;
            let enabled = !before;
            transaction::apply(io, before, enabled, permit)?;
            Ok(enabled)
        })
    }

    fn with_io<T>(&self, task: impl FnOnce(&dyn Io) -> Result<T>) -> Result<T> {
        let _guard = self
            .operation
            .lock()
            .map_err(|_| anyhow!("飞行模式操作锁异常"))?;
        #[cfg(test)]
        {
            let _ = task;
            bail!("隔离测试未注入飞行模式通道");
        }
        #[cfg(not(test))]
        {
            task(&native::Session::connect()?)
        }
    }
}
