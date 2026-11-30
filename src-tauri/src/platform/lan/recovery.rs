use super::{
    model::*,
    store::{self, Record},
    transaction,
};
use anyhow::{Result, ensure};
use std::{cell::RefCell, path::Path};

pub(super) struct Prepared<'a, T> {
    pub io: &'a T,
    pub path: &'a Path,
    pub record: &'a RefCell<Record>,
}

impl<T: transaction::Io> Prepared<'_, T> {
    pub fn execute(
        &self,
        plan: &transaction::Plan,
        touched: &mut transaction::Touched,
        restoring: bool,
    ) -> Result<()> {
        transaction::execute(self, plan, touched, || {
            if !restoring {
                let mut old = self.record.borrow_mut();
                let mut next = old.clone();
                next.remember(plan)?;
                store::write(self.path, &old, &next)?;
                *old = next;
            }
            Ok(())
        })
    }

    pub fn report(&self, error: Option<String>) -> Result<()> {
        let mut old = self.record.borrow_mut();
        let mut next = old.clone();
        next.last_error = error;
        if *old != next {
            store::write(self.path, &old, &next)?;
            *old = next;
        } else {
            self.check_owner(&old)?;
        }
        Ok(())
    }

    fn check_owner(&self, expected: &Record) -> Result<()> {
        ensure!(
            store::read(self.path)? == *expected,
            "网卡恢复记录已被其他程序修改"
        );
        Ok(())
    }
}

impl<T: transaction::Io> transaction::Io for Prepared<'_, T> {
    fn inspect(&self, instance: &str) -> Result<Device> {
        self.io.inspect(instance)
    }

    fn write(&self, identity: &Identity, changes: &[Change]) -> Result<()> {
        self.check_owner(&self.record.borrow())?;
        self.io.write(identity, changes)
    }
}
