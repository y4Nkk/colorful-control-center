use super::Io;
use anyhow::{Result, bail};
use std::time::{Duration, Instant};

pub(super) use crate::hal::airplane::Session;

impl Io for Session {
    fn current(&self) -> Result<bool> {
        self.enabled()
    }

    fn set(&self, enabled: bool) -> Result<()> {
        self.set_enabled(enabled)
    }

    fn observed(&self, enabled: bool, permit: &mut dyn FnMut() -> Result<()>) -> Result<()> {
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            permit()?;
            if self.current()? == enabled {
                return Ok(());
            }
            if Instant::now() >= deadline {
                bail!("等待 Windows 飞行模式报告超时");
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}
