use super::*;
use std::cell::Cell;

#[test]
fn only_unsupported_fields_are_disabled_for_the_current_device() {
    let mut state = Connection::new("GPU-a".into());
    let original = state.id;
    let calls = Cell::new(0);
    let unsupported = || -> Result<u32, NvmlError> {
        calls.set(calls.get() + 1);
        Err(NvmlError::NotSupported)
    };
    for _ in 0..2 {
        assert_eq!(
            state.support.read(Query::Encoder, unsupported).unwrap(),
            None
        );
    }
    assert_eq!(calls.get(), 1);
    assert_eq!(
        state
            .support
            .read(Query::Decoder, || Err::<u32, _>(NvmlError::Timeout))
            .unwrap(),
        None
    );
    assert_eq!(
        state.support.read(Query::Decoder, || Ok(0)).unwrap(),
        Some(0)
    );
    assert!(matches!(
        state
            .support
            .read(Query::Memory, || Err::<u32, _>(NvmlError::GpuLost)),
        Err(NvmlError::GpuLost)
    ));
    assert_eq!(
        state.support.read(Query::Encoder, unsupported).unwrap(),
        None
    );
    let mut state = Connection::new("GPU-b".into());
    assert_ne!(state.id, original);
    assert_eq!(
        state.support.read(Query::Encoder, || Ok(42)).unwrap(),
        Some(42)
    );
}

#[test]
fn valid_static_fields_are_cached_and_discarded_when_the_device_changes() {
    let mut state = Connection::new("GPU-a".into());
    for value in [4096, 2048] {
        assert_eq!(
            state
                .support
                .static_value(&mut state.cuda_cores, Query::CudaCores, || Ok(value))
                .unwrap(),
            Some(4096),
        );
    }
    let reconnected = Connection::new(state.uuid.clone());
    assert_eq!(reconnected.uuid, state.uuid);
    assert_ne!(reconnected.id, state.id);
    assert_eq!(reconnected.cuda_cores, None);
}

#[test]
fn selection_is_stable_across_enumeration_order_and_skips_inaccessible_devices() {
    let candidate = |pci, uuid: &str| {
        Ok(DeviceIdentity {
            pci,
            uuid: uuid.into(),
        })
    };
    let open = |uuid: &str| {
        if uuid == "GPU-offline" {
            Err(NvmlError::GpuLost)
        } else {
            Ok(())
        }
    };
    let inventory = || {
        [
            Err(NvmlError::NoPermission),
            candidate([0, 8, 0], "GPU-a"),
            candidate([0, 2, 0], "GPU-z"),
            candidate([u32::MAX; 3], "GPU-without-pci"),
            candidate([0, 1, 0], "GPU-offline"),
        ]
    };
    assert_eq!(select_device(inventory(), open).unwrap(), "GPU-z");
    assert_eq!(
        select_device(inventory().into_iter().rev(), open).unwrap(),
        "GPU-z"
    );
    assert_eq!(
        select_device(
            [candidate([0, 2, 0], "GPU-z"), candidate([0, 2, 0], "GPU-a")],
            open
        )
        .unwrap(),
        "GPU-a"
    );
}

#[test]
fn discovery_reports_no_access_and_propagates_driver_uninitialization() {
    let error = select_device(
        [Err(NvmlError::NoPermission), Err(NvmlError::GpuLost)],
        |_| unreachable!(),
    )
    .unwrap_err();
    assert!(matches!(
        error.downcast_ref(),
        Some(NvmlError::NoPermission)
    ));
    let candidate = Ok(DeviceIdentity {
        pci: [0, 1, 0],
        uuid: "GPU-a".into(),
    });
    let error = select_device([candidate], |_| Err(NvmlError::Uninitialized)).unwrap_err();
    assert!(matches!(
        error.downcast_ref::<NvmlError>(),
        Some(NvmlError::Uninitialized)
    ));
}

#[test]
fn valid_direct_power_limit_skips_field_and_unavailable_direct_uses_live_field() {
    let mut support = QuerySupport::default();
    assert_eq!(
        support
            .enforced_power_limit_mw(|| Ok(115_500), || panic!("valid direct value wins"))
            .unwrap(),
        Some(115_500)
    );
    assert_eq!(
        support
            .enforced_power_limit_mw(|| Err(NvmlError::NotSupported), || Ok(Some(85_000)))
            .unwrap(),
        Some(85_000)
    );
    assert_eq!(
        support
            .enforced_power_limit_mw(
                || panic!("unsupported direct query is cached"),
                || Ok(Some(95_000))
            )
            .unwrap(),
        Some(95_000)
    );
}

#[test]
fn invalid_power_limits_stay_unknown_and_connection_errors_propagate() {
    let mut support = QuerySupport::default();
    assert_eq!(
        support
            .enforced_power_limit_mw(|| Ok(0), || Ok(Some(u32::MAX)))
            .unwrap(),
        None
    );
    assert_eq!(
        support
            .enforced_power_limit_mw(|| Ok(u32::MAX), || Err(NvmlError::NotSupported))
            .unwrap(),
        None
    );
    assert_eq!(
        support
            .enforced_power_limit_mw(|| Ok(0), || panic!("field support is cached independently"))
            .unwrap(),
        None
    );
    let mut connection = QuerySupport::default();
    assert!(matches!(
        connection.enforced_power_limit_mw(|| Err(NvmlError::GpuLost), || panic!("lost device")),
        Err(NvmlError::GpuLost)
    ));
    assert!(matches!(
        connection.enforced_power_limit_mw(|| Ok(0), || Err(NvmlError::Uninitialized)),
        Err(NvmlError::Uninitialized)
    ));
    for sample in [
        SampleValue::I64(-1),
        SampleValue::U64(u64::MAX),
        SampleValue::F64(f64::NAN),
    ] {
        assert_eq!(limit_mw(sample), None);
    }
    assert_eq!(limit_mw(SampleValue::U64(72_500)), Some(72_500));
}
