use super::*;
use crate::platform::lan::{
    recovery::Prepared,
    worker::{Invocation, Operation},
};
struct JournalRequired<'a> {
    io: &'a Memory,
    path: &'a std::path::Path,
}
impl Io for JournalRequired<'_> {
    fn inspect(&self, instance: &str) -> Result<Device> {
        self.io.inspect(instance)
    }
    fn write(&self, identity: &Identity, changes: &[Change]) -> Result<()> {
        let record = store::read(self.path)?;
        if !record.devices.iter().any(|device| {
            &device.identity == identity
                && changes
                    .iter()
                    .all(|change| device.fields.contains_key(&change.field))
        }) {
            bail!("批次原值尚未全部记录，禁止写入");
        }
        self.io.write(identity, changes)
    }
}
#[test]
fn entire_netadapter_batch_is_recorded_before_the_first_write() {
    for failure in 1..=3 {
        let io = Memory::new();
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("network-power-recovery.json");
        let guarded = JournalRequired {
            io: &io,
            path: &path,
        };
        let prepared = Prepared {
            io: &guarded,
            path: &path,
            record: &RefCell::new(Record::default()),
        };
        let plan = plan(&io.current());
        io.0.borrow_mut().failures = vec![failure];
        assert!(
            prepared
                .execute(&plan, &mut Default::default(), false)
                .is_err()
        );
        let record = store::read(&path).unwrap();
        assert_eq!(record.devices[0].fields.len(), 3);
        assert_eq!(io.current(), device());
        assert_eq!(record.devices[0].fields[&Field::SelectiveSuspend], false);
    }
}
#[test]
fn first_persistence_failure_prevents_any_system_mutation() {
    let io = Memory::new();
    let directory = tempfile::tempdir().unwrap();
    let parent = directory.path().join("not-a-directory");
    std::fs::write(&parent, b"keep").unwrap();
    let path = parent.join("network-power-recovery.json");
    let prepared = Prepared {
        io: &io,
        path: &path,
        record: &RefCell::new(Record::default()),
    };
    assert!(
        prepared
            .execute(&plan(&io.current()), &mut Default::default(), false)
            .is_err()
    );
    assert_eq!(io.0.borrow().writes, 0);
    assert_eq!(std::fs::read(parent).unwrap(), b"keep");
}
#[test]
fn changed_recovery_file_prevents_writes_and_preserves_external_contents() {
    let io = Memory::new();
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("network-power-recovery.json");
    let mut external = Record::default();
    external.last_error = Some("外部记录".into());
    store::write(&path, &Record::default(), &external).unwrap();
    let prepared = Prepared {
        io: &io,
        path: &path,
        record: &RefCell::new(Record::default()),
    };
    assert!(
        prepared
            .execute(&plan(&io.current()), &mut Default::default(), false)
            .is_err()
    );
    assert_eq!(io.0.borrow().writes, 0);
    assert_eq!(store::read(&path).unwrap(), external);
}
#[test]
fn reopen_restores_created_values_and_last_error_is_explicitly_cleared() {
    let io = Memory::new();
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("network-power-recovery.json");
    {
        let prepared = Prepared {
            io: &io,
            path: &path,
            record: &RefCell::new(Record::default()),
        };
        prepared
            .execute(&plan(&io.current()), &mut Default::default(), false)
            .unwrap();
        prepared.report(Some("隔离后续失败".into())).unwrap();
    }
    let record = store::read(&path).unwrap();
    assert_eq!(record.last_error.as_deref(), Some("隔离后续失败"));
    let restore = record.restore_plan(&io.current()).unwrap().unwrap();
    let prepared = Prepared {
        io: &io,
        path: &path,
        record: &RefCell::new(record),
    };
    prepared
        .execute(&restore, &mut Default::default(), true)
        .unwrap();
    prepared.report(None).unwrap();
    assert_eq!(io.current(), device());
    assert!(store::read(&path).unwrap().last_error.is_none());
}
#[test]
fn review_digest_binds_driver_support_actual_values_and_recovery_records() {
    let original = frame(&device());
    let record = Record::default();
    let revision = digest(&(&original, &record)).unwrap();
    let mut changed = original.clone();
    changed.devices[0]
        .values
        .insert(Field::WakeOnMagicPacket, None);
    assert_ne!(revision, digest(&(&changed, &record)).unwrap());
    let mut changed = original.clone();
    changed.devices[0]
        .values
        .insert(Field::WakeOnMagicPacket, Some(true));
    assert_ne!(revision, digest(&(&changed, &record)).unwrap());
    let mut changed = record;
    changed.remember(&plan(&device())).unwrap();
    assert_ne!(revision, digest(&(&original, &changed)).unwrap());
}
#[test]
fn worker_arguments_round_trip_unicode_as_inert_hex_and_bind_the_request_file() {
    use crate::platform::lan::{
        authorization::Binding,
        worker::{Intent, hash_bytes},
    };
    let root = tempfile::Builder::new()
        .prefix("隔离 目录")
        .tempdir()
        .unwrap();
    let binding = Binding {
        parent_id: 1,
        token: "0123456789abcdef0123456789abcdef".into(),
    };
    let directory = tempfile::Builder::new()
        .prefix(&format!(".lan-session-{}-", binding.token))
        .tempdir_in(root.path())
        .unwrap();
    let operation = Operation {
        intent: Intent::Apply {
            request: request(&device()),
        },
        recovery_file: root.path().join("network-power-recovery.json"),
    };
    let bytes = operation.encoded().unwrap();
    std::fs::write(directory.path().join("request.json"), &bytes).unwrap();
    let invocation = Invocation {
        session_dir: directory.path().into(),
        request_hash: hash_bytes(&bytes),
        authorization: binding,
    };
    let arguments = invocation.arguments().unwrap();
    let decoded =
        Invocation::from_args(&arguments.split(' ').map(str::to_owned).collect::<Vec<_>>())
            .unwrap();
    assert_eq!(
        decoded.operation().unwrap().recovery_file,
        operation.recovery_file
    );
    assert!(Invocation::from_args(&["--windows-network-policy".into(), "zz".into()]).is_err());
    std::fs::write(directory.path().join("request.json"), b"{}").unwrap();
    assert!(decoded.operation().is_err());
    let mut invalid = serde_json::to_value(&operation).unwrap();
    invalid["restoring"] = serde_json::json!(true);
    assert!(serde_json::from_value::<Operation>(invalid).is_err());
}

#[test]
fn malformed_or_oversized_identity_is_rejected_before_persistence() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("network-power-recovery.json");
    let empty = Record::default();
    let mut bad = empty.clone();
    let mut identity = device().identity;
    identity.driver = "x".repeat(513);
    bad.devices.push(store::Initial {
        identity,
        fields: BTreeMap::from([(Field::SelectiveSuspend, false)]),
    });
    assert!(store::write(&path, &empty, &bad).is_err());
    assert!(!path.exists());
}
