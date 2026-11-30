use super::*;
use crate::hal::power_plan::SCHEMES;
use anyhow::bail;

struct Memory {
    state: Mutex<State>,
    reads: std::sync::atomic::AtomicUsize,
}
struct State {
    denied: [bool; 2],
    active: u128,
    plans: BTreeMap<u128, [u32; 2]>,
    writes: usize,
    failures: Vec<usize>,
    blocked: Option<String>,
    switch_at: Option<usize>,
    external_field: bool,
    activations: Vec<u128>,
}
impl Memory {
    fn new() -> Self {
        Self {
            state: Mutex::new(State {
                denied: [false; 2],
                active: 999,
                plans: SCHEMES
                    .into_iter()
                    .chain([999])
                    .map(|id| (id, [0, 0]))
                    .collect(),
                writes: 0,
                failures: vec![],
                blocked: None,
                switch_at: None,
                external_field: false,
                activations: vec![],
            }),
            reads: Default::default(),
        }
    }
    fn finish(state: &mut State) -> Result<()> {
        state.writes += 1;
        if state.switch_at == Some(state.writes) {
            state.active = SCHEMES[2];
        }
        if state.external_field && state.writes == 1 {
            state.plans.get_mut(&999).unwrap()[1] = 1;
        }
        if state.failures.contains(&state.writes) {
            bail!("隔离电源API部分成功后失败");
        }
        Ok(())
    }
}
impl PowerAccess for Memory {
    fn scheme_name(&self, id: u128) -> Result<String> {
        ensure!(
            self.state.lock().unwrap().plans.contains_key(&id),
            "隔离计划不存在"
        );
        Ok(format!("隔离计划 {id:x}"))
    }
    fn check_active_scheme_write(&self) -> Result<()> {
        Ok(())
    }
    fn lid_action(&self, _: u128) -> Result<[u32; 2]> {
        anyhow::bail!("此隔离提供者未注入合盖计划动作")
    }
    fn battery_action(&self, _: u128, _: crate::hal::power_plan::BatteryAction) -> Result<u32> {
        bail!("此隔离提供者未注入电池计划动作")
    }
    fn battery_level(&self, _: u128, _: crate::hal::power_plan::BatteryLevel) -> Result<[u32; 2]> {
        bail!("此隔离提供者未注入电池计划阈值")
    }
    fn set_battery_level(
        &self,
        _: u128,
        _: crate::hal::power_plan::BatteryLevel,
        _: bool,
        _: u32,
    ) -> Result<()> {
        bail!("此隔离提供者未注入电池计划阈值")
    }
    fn brightness(&self, _: u128) -> anyhow::Result<[u32; 2]> {
        anyhow::bail!("此隔离提供者未注入屏幕亮度字段")
    }
    fn set_brightness(&self, _: u128, _: bool, _: u32) -> anyhow::Result<()> {
        anyhow::bail!("此隔离提供者未注入屏幕亮度字段")
    }

    fn active(&self) -> Result<u128> {
        self.reads
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Ok(self.state.lock().unwrap().active)
    }
    fn schemes(&self) -> Result<Vec<u128>> {
        self.reads
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Ok(self.state.lock().unwrap().plans.keys().copied().collect())
    }
    fn check_usb_write(&self, ac: bool) -> Result<()> {
        ensure!(
            !self.state.lock().unwrap().denied[usize::from(!ac)],
            "Windows 拒绝该设置"
        );
        Ok(())
    }
    fn usb(&self, scheme: u128) -> Result<[u32; 2]> {
        self.reads
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        self.state
            .lock()
            .unwrap()
            .plans
            .get(&scheme)
            .copied()
            .context("隔离计划不存在")
    }
    fn set_usb(&self, scheme: u128, ac: bool, value: u32) -> Result<()> {
        let mut state = self.state.lock().unwrap();
        state.plans.get_mut(&scheme).context("隔离计划不存在")?[usize::from(!ac)] = value;
        Self::finish(&mut state)
    }
    fn aspm(&self, _: u128) -> Result<[u32; 2]> {
        bail!("USB事务不应读取ASPM")
    }
    fn set_aspm(&self, _: u128, _: bool, _: u32) -> Result<()> {
        bail!("USB事务不应写入ASPM")
    }
    fn activate(&self, scheme: u128) -> Result<()> {
        let mut state = self.state.lock().unwrap();
        state.active = scheme;
        state.activations.push(scheme);
        Self::finish(&mut state)
    }
}
impl Io for Memory {
    fn power(&self) -> &dyn PowerAccess {
        self
    }
    fn ensure_write(&self) -> Result<()> {
        if let Some(reason) = &self.state.lock().unwrap().blocked {
            bail!(reason.clone());
        }
        Ok(())
    }
}
fn edit(io: &Memory, path: &std::path::Path, ac: Option<bool>, dc: Option<bool>) -> Result<()> {
    let (frame, _) = read_frame(io)?;
    let original = store::read(path)?;
    let changes = frame.changes(&Targets { ac, dc })?;
    transaction::preflight(io, &frame, &changes)?;
    store::remember(path, &original, &changes)?;
    transaction::execute(io, &frame, &changes, &mut Vec::new())
}

#[test]
fn edits_active_custom_plan_readback_and_restores_after_record_is_reopened() {
    let io = Memory::new();
    let private = tempfile::tempdir().unwrap();
    let path = private.path().join("usb-recovery.json");
    edit(&io, &path, Some(true), None).unwrap();
    {
        let mut state = io.state.lock().unwrap();
        assert_eq!(state.plans[&999], [1, 0]);
        assert_eq!(state.plans[&SCHEMES[0]], [0, 0]);
        assert_eq!(state.activations, vec![999]);
        state.plans.get_mut(&999).unwrap()[1] = 1;
        state.active = SCHEMES[0];
    }
    let before = store::read(&path).unwrap();
    let (frame, _) = read_frame(&io).unwrap();
    let changes = frame.initial_changes(&before).unwrap();
    transaction::execute(&io, &frame, &changes, &mut Vec::new()).unwrap();
    let state = io.state.lock().unwrap();
    assert_eq!(state.plans[&999], [0, 1]);
    assert_eq!(state.active, SCHEMES[0]);
    assert_eq!(state.activations, vec![999]);
}

#[test]
fn unknown_or_denied_writes_leave_all_plans_and_recovery_untouched() {
    let io = Memory::new();
    let private = tempfile::tempdir().unwrap();
    let path = private.path().join("usb-recovery.json");
    io.state.lock().unwrap().denied[1] = true;
    assert!(edit(&io, &path, Some(true), Some(true)).is_err());
    assert!(!path.exists());
    assert_eq!(io.state.lock().unwrap().writes, 0);
    io.state.lock().unwrap().plans.get_mut(&999).unwrap()[0] = 2;
    let (frame, issue) = read_frame(&io).unwrap();
    let profile = status(&io, &frame, &Baseline::new(), issue).unwrap();
    assert_eq!(profile.active_values.ac, None);
    assert!(profile.ac_blocked_reason.unwrap().contains("未报告"));
    assert!(profile.dc_blocked_reason.unwrap().contains("拒绝"));
    assert!(edit(&io, &path, Some(true), None).is_err());
}

#[test]
fn partial_failure_compensates_and_retains_first_baseline() {
    let io = Memory::new();
    let private = tempfile::tempdir().unwrap();
    let path = private.path().join("usb-recovery.json");
    io.state.lock().unwrap().failures = vec![2];
    assert!(edit(&io, &path, Some(true), Some(true)).is_err());
    assert_eq!(io.state.lock().unwrap().plans[&999], [0, 0]);
    assert_eq!(
        store::read(&path).unwrap()[&SchemeId(999)],
        Targets {
            ac: Some(false),
            dc: Some(false)
        }
    );
}

#[test]
fn reactivation_never_replaces_an_externally_selected_plan() {
    let io = Memory::new();
    let private = tempfile::tempdir().unwrap();
    let path = private.path().join("usb-recovery.json");
    io.state.lock().unwrap().switch_at = Some(1);
    assert!(edit(&io, &path, Some(true), None).is_err());
    let state = io.state.lock().unwrap();
    assert_eq!(state.active, SCHEMES[2]);
    assert_eq!(state.plans[&999], [0, 0]);
    assert!(state.activations.is_empty());
}

#[test]
fn saved_guid_and_readback_invalidate_old_previews_and_removed_plans() {
    let io = Memory::new();
    let private = tempfile::tempdir().unwrap();
    let path = private.path().join("usb-recovery.json");
    let (old, _) = read_frame(&io).unwrap();
    let version = old.revision(&Baseline::new()).unwrap();
    edit(&io, &path, Some(true), None).unwrap();
    let initial = store::read(&path).unwrap();
    let (current, _) = read_frame(&io).unwrap();
    assert!(current.review(&initial, &version).is_err());
    let mut state = io.state.lock().unwrap();
    state.active = SCHEMES[0];
    state.plans.remove(&999);
    drop(state);
    let (current, _) = read_frame(&io).unwrap();
    assert!(current.initial_changes(&initial).is_err());
}
