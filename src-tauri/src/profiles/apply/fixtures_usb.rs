use super::*;

impl crate::platform::usb::Io for Device {
    fn power(&self) -> &dyn crate::hal::power_plan::PowerAccess {
        self
    }
    fn ensure_write(&self) -> anyhow::Result<()> {
        Ok(())
    }
}
