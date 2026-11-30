use super::test_fixture::device;
use super::{
    model::*,
    store::{self, Record},
    transaction::{self, Io, Plan},
};
use anyhow::{Result, bail};
use std::{cell::RefCell, collections::BTreeMap};

#[path = "authorization_tests.rs"]
mod authorization_tests;
#[path = "controller_tests.rs"]
mod controller_tests;
#[path = "recovery_tests.rs"]
mod recovery_tests;

fn frame(device: &Device) -> Frame {
    Frame {
        devices: vec![device.clone()],
    }
}

fn request(device: &Device) -> Request {
    Request {
        expected_revision: revision(&frame(device), &Record::default()).unwrap(),
        device_id: device.identity.instance.clone(),
        values: BTreeMap::from([
            (Field::SelectiveSuspend, true),
            (Field::WakeOnMagicPacket, true),
            (Field::WakeOnPattern, true),
        ]),
    }
}

fn plan(device: &Device) -> Plan {
    Plan {
        expected: device.clone(),
        changes: changes(&frame(device), &request(device)).unwrap(),
    }
}

struct Simulated {
    adapter: Device,
    writes: usize,
    failures: Vec<usize>,
}

struct Memory(RefCell<Simulated>);
impl Memory {
    fn new() -> Self {
        Self(RefCell::new(Simulated {
            adapter: device(),
            writes: 0,
            failures: Vec::new(),
        }))
    }

    fn current(&self) -> Device {
        self.0.borrow().adapter.clone()
    }
}

impl Io for Memory {
    fn inspect(&self, id: &str) -> Result<Device> {
        Ok(frame(&self.current()).device(id)?.clone())
    }

    fn write(&self, identity: &Identity, changes: &[Change]) -> Result<()> {
        let mut memory = self.0.borrow_mut();
        if &memory.adapter.identity != identity {
            bail!("隔离网卡身份变化");
        }
        for change in changes {
            if memory.adapter.values[&change.field] != Some(change.before) {
                bail!("隔离网卡数值变化");
            }
            memory
                .adapter
                .values
                .insert(change.field, Some(change.target));
            memory.writes += 1;
            if memory.failures.contains(&memory.writes) {
                bail!("隔离批次在写入后失败");
            }
        }
        Ok(())
    }
}

#[test]
fn driver_support_controls_target_availability_and_old_fields_are_rejected() {
    let mut request = request(&device());
    request.values.insert(Field::DeviceSleepOnDisconnect, true);
    assert!(changes(&frame(&device()), &request).is_err());
    let mut json = serde_json::to_value(request).unwrap();
    json["values"]["s5WakeOnLan"] = serde_json::json!(true);
    assert!(serde_json::from_value::<Request>(json).is_err());
}

#[test]
fn partial_batch_failure_reconciles_actual_fields_and_preserves_unsupported_values() {
    for failure in 1..=3 {
        let io = Memory::new();
        io.0.borrow_mut().failures = vec![failure];
        let mut touched = transaction::Touched::default();
        assert!(transaction::execute(&io, &plan(&io.current()), &mut touched, || Ok(())).is_err());
        assert!(!touched.dirty());
        assert_eq!(io.current(), device());
        assert_eq!(io.0.borrow().writes, failure * 2);
    }
}

#[test]
fn rollback_refuses_a_replaced_driver() {
    let io = Memory::new();
    let original = plan(&io.current());
    let mut touched = transaction::Touched::default();
    transaction::execute(&io, &original, &mut touched, || Ok(())).unwrap();
    io.0.borrow_mut().adapter.identity.driver = "替换驱动".into();
    assert!(transaction::rollback(&io, &original, &mut touched).is_err());
    assert!(touched.dirty());
}
