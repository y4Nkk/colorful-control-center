use super::*;
use crate::{gpuctl::GpuController, hal::Hal};

impl Controller {
    pub fn read_runtime(&self, hal: &Hal, clocks: &GpuController) -> Result<Profile> {
        let scope = self.scope()?;
        let _gate = hal.begin_write()?;
        let profile = scope.read(hal)?;
        scope::sync_connections(hal, clocks, &profile.devices)?;
        Ok(profile)
    }
}
