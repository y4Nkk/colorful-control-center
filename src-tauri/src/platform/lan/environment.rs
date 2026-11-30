use super::{authorization::Authorized, model::Frame, worker::Operation};
use crate::hal::Hal;
use anyhow::Result;

pub(crate) trait Environment: Send + Sync {
    fn frame(&self, hal: &Hal) -> Result<Frame>;
    fn authorize(&self, operation: Operation) -> Result<Box<dyn Authorized>>;
}

#[cfg(not(test))]
pub(super) struct Native;

#[cfg(not(test))]
impl Environment for Native {
    fn frame(&self, _: &Hal) -> Result<Frame> {
        super::native::frame()
    }

    fn authorize(&self, operation: Operation) -> Result<Box<dyn Authorized>> {
        super::authorization::prepare(operation)
    }
}
