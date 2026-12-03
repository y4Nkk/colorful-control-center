use super::*;
use crate::power_budget::device::{NotWritten, mutation};
use std::cell::Cell;

struct Registers {
    pl: Cell<u64>,
    rapl: Cell<u64>,
    writes: Cell<usize>,
    discard: Cell<bool>,
}

impl Registers {
    fn new() -> Self {
        // PL1 starts enabled, PL2 disabled, with nonzero clamp and time-window bits.
        Self {
            pl: Cell::new((0x8000 | 480) | (760 << 32) | (1 << 22) | (1 << 48)),
            rapl: Cell::new(3),
            writes: Cell::new(0),
            discard: Cell::new(false),
        }
    }
}

impl MsrAccess for Registers {
    fn read(&self, address: u32) -> Result<u64, String> {
        match address {
            MSR_RAPL_POWER_UNIT => Ok(self.rapl.get()),
            MSR_PKG_POWER_LIMIT => Ok(self.pl.get()),
            _ => panic!("unexpected read"),
        }
    }

    fn write(&self, address: u32, value: u64) -> Result<(), String> {
        assert_eq!(address, MSR_PKG_POWER_LIMIT);
        self.writes.set(self.writes.get() + 1);
        if !self.discard.get() {
            self.pl.set(value);
        }
        Ok(())
    }
}

fn target() -> Limits {
    Limits {
        pl1_w: 45.12,
        pl2_w: 89.18,
    }
}

#[test]
fn budget_cpu_rounds_down_and_restores_both_enable_bits_preserving_current_other_fields() {
    let io = Registers::new();
    let initial = read(&io).unwrap();
    let applied = mutation(&|| Ok(()), |begin| set(&io, &initial, target(), begin)).unwrap();
    assert_eq!(
        applied.limits,
        Limits {
            pl1_w: 45.0,
            pl2_w: 89.125
        }
    );
    assert_ne!(applied.raw & (1 << 47), 0);
    assert_eq!(io.pl.get(), applied.raw);
    let other_change = (1 << 17) | (1 << 48);
    io.pl.set(io.pl.get() ^ other_change);
    mutation(&|| Ok(()), |begin| restore(&io, &applied, &initial, begin)).unwrap();
    assert_eq!(io.pl.get(), initial.raw ^ other_change);
    mutation(&|| Ok(()), |begin| restore(&io, &applied, &initial, begin)).unwrap();
    assert_eq!(io.writes.get(), 2);
}

#[test]
fn budget_cpu_rejects_changed_enables_unit_or_lock_before_any_write() {
    let io = Registers::new();
    let initial = read(&io).unwrap();
    for (raw, unit) in [
        (initial.raw ^ (1 << 15), 3),
        (initial.raw | (1 << 63), 3),
        (initial.raw, 4),
        (initial.raw | (1 << 47), 3),
    ] {
        io.pl.set(raw);
        io.rapl.set(unit);
        let error = mutation(&|| Ok(()), |begin| set(&io, &initial, target(), begin)).unwrap_err();
        assert!(error.is::<NotWritten>());
    }
    assert_eq!(io.writes.get(), 0);
}

#[test]
fn budget_cpu_detects_readback_failure_and_keeps_overridden_limit_on_restore() {
    let io = Registers::new();
    let initial = read(&io).unwrap();
    io.discard.set(true);
    let error = mutation(&|| Ok(()), |begin| set(&io, &initial, target(), begin)).unwrap_err();
    assert!(!error.is::<NotWritten>());
    assert!(error.to_string().contains("回读不一致"));
    io.discard.set(false);
    let applied = mutation(&|| Ok(()), |begin| set(&io, &initial, target(), begin)).unwrap();
    io.pl.set(io.pl.get() ^ 1);
    let error = mutation(&|| Ok(()), |begin| restore(&io, &applied, &initial, begin)).unwrap_err();
    assert!(error.is::<NotWritten>());
    assert_eq!(io.pl.get(), applied.raw ^ 1);
    assert_eq!(io.writes.get(), 2);
}
