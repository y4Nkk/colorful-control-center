//! 风扇曲线引擎（纯逻辑，无硬件访问，单元测试覆盖）。
//!
//! 两种执行模式（docs/oem-dchu-contract.md §5）：
//! - **OEM 曲线模式**：固件提供两个可调点
//!   （T2/D2、T3/D3，T1/D1 与 100/100 固定）经 cmd14 写入固件——固件执行
//!   曲线；独立监护负责异常时恢复自动模式
//! - **软件闭环模式**：引擎逐 tick 经 OEM cmd4/C1 输出逐通道 duty，
//!   配置与包由 software_fan 拥有，独立监护负责异常时恢复自动控制。

/// OEM cmd12 保存的是测速周期计数；与原厂界面的计算顺序及取整一致。
pub fn oem_tachometer_rpm(counter: u16) -> f64 {
    if counter == 0 {
        return 0.0;
    }
    (60.0 / (5.565217391304348E-05 * f64::from(counter)) * 2.0).round_ties_even()
}

/// 曲线控制点。duty 以 % 计（写入钳位 ≥20% 防失速，安全设计 docs/design.md §4）。
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CurvePoint {
    pub temp_c: f64,
    pub duty_pct: f64,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FanCurve {
    /// 按 temp 升序；首点 temp 为起始温度，末点之后保持末点 duty
    pub points: Vec<CurvePoint>,
    /// 滞后回差：温度下降超过该值才允许 duty 回落（°C）
    pub hysteresis_c: f64,
    /// 斜坡限制：每秒最大 duty 变化（百分点/秒）
    pub ramp_pct_per_s: f64,
}

pub const MIN_DUTY_PCT: f64 = 20.0;
pub const MAX_DUTY_PCT: f64 = 100.0;
/// 温度熔断阈值：超过即强制全速（安全设计）
pub const THERMAL_FUSE_C: f64 = 95.0;

impl FanCurve {
    /// 构造并规范化：按温度排序、去重、钳位 duty ≥ MIN_DUTY。
    pub fn new(mut points: Vec<CurvePoint>, hysteresis_c: f64, ramp_pct_per_s: f64) -> Self {
        points.sort_by(|a, b| a.temp_c.total_cmp(&b.temp_c));
        points.dedup_by(|a, b| (a.temp_c - b.temp_c).abs() < f64::EPSILON);
        for p in &mut points {
            p.duty_pct = p.duty_pct.clamp(MIN_DUTY_PCT, MAX_DUTY_PCT);
        }
        Self {
            points,
            hysteresis_c,
            ramp_pct_per_s,
        }
    }

    /// 分段线性插值；低于首点取首点 duty，高于末点取末点 duty。
    pub fn interpolate(&self, temp_c: f64) -> f64 {
        let points = &self.points;
        if points.is_empty() {
            return MIN_DUTY_PCT;
        }
        if temp_c <= points[0].temp_c {
            return points[0].duty_pct;
        }
        let last = points[points.len() - 1];
        if temp_c >= last.temp_c {
            return last.duty_pct;
        }
        for window in points.windows(2) {
            let (a, b) = (window[0], window[1]);
            if temp_c <= b.temp_c {
                let t = (temp_c - a.temp_c) / (b.temp_c - a.temp_c);
                return a.duty_pct + t * (b.duty_pct - a.duty_pct);
            }
        }
        last.duty_pct
    }

    /// 单 tick 评估：输入 max(CPU, GPU) 温度与上次输出，输出本 tick duty。
    /// 规则：插值 → 熔断（>95°C 全速）→ 滞后回差 → 斜坡限制 → 钳位。
    pub fn evaluate(&self, temp_c: f64, last_duty: f64, dt_s: f64) -> f64 {
        if !temp_c.is_finite() || temp_c >= THERMAL_FUSE_C {
            return MAX_DUTY_PCT;
        }
        let mut target = self.interpolate(temp_c);
        // 滞后回差：目标比上次输出低时，要求温度已回落超过 hysteresis 才跟随
        let last_point_temp = self.temp_for_duty(last_duty);
        if target < last_duty && (last_point_temp - temp_c) < self.hysteresis_c {
            target = last_duty;
        }
        // 斜坡限制
        let max_step = self.ramp_pct_per_s * dt_s.max(0.0);
        let next = last_duty + (target - last_duty).clamp(-max_step, max_step);
        next.clamp(MIN_DUTY_PCT, MAX_DUTY_PCT)
    }

    /// 反查：达到某 duty 的最低温度点（滞后判断用；用插值上限逼近）。
    fn temp_for_duty(&self, duty: f64) -> f64 {
        for pair in self.points.windows(2) {
            if duty >= pair[0].duty_pct
                && duty <= pair[1].duty_pct
                && pair[1].duty_pct > pair[0].duty_pct
            {
                let ratio = (duty - pair[0].duty_pct) / (pair[1].duty_pct - pair[0].duty_pct);
                return pair[0].temp_c + ratio * (pair[1].temp_c - pair[0].temp_c);
            }
        }
        self.points
            .last()
            .map(|p| p.temp_c)
            .unwrap_or(THERMAL_FUSE_C)
    }
}

/// 未指定的端点沿用设备即时曲线。
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct OemCurvePoints {
    pub t1: Option<f64>,
    pub d1: Option<f64>,
    pub t2: f64,
    pub d2: f64,
    pub t3: f64,
    pub d3: f64,
    pub t4: Option<f64>,
}

#[derive(Clone, Copy, Debug)]
pub struct OemFanAnchors {
    pub t1: f64,
    pub d1: f64,
    pub t4: f64,
    pub d4: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct OemFanCurveInput {
    pub anchors: OemFanAnchors,
    pub points: OemCurvePoints,
}

pub type OemCurveRow = [u8; 14];
pub type OemCurveTable = [Option<OemCurveRow>; 3];

impl OemFanCurveInput {
    fn positions(&self) -> ([f64; 4], [f64; 4]) {
        let anchors = self.anchors;
        let p = self.points;
        (
            [
                p.t1.unwrap_or(anchors.t1),
                p.t2,
                p.t3,
                p.t4.unwrap_or(anchors.t4),
            ],
            [p.d1.unwrap_or(anchors.d1), p.d2, p.d3, anchors.d4],
        )
    }
}

/// OEM 的 Math.Round 使用中点取偶数；保留其除法/乘法顺序，避免浮点误差。
pub fn oem_duty_byte(pct: f64) -> u8 {
    (pct / 100.0 * 255.0).round_ties_even() as u8
}

pub fn oem_duty_percent(raw: u8) -> u8 {
    (f64::from(raw) / 255.0 * 100.0).round_ties_even() as u8
}

const OEM_FAN_MODES: [(u8, u8); 7] = [
    (0, 0x02),
    (1, 0x10),
    (2, 0x08),
    (5, 0x01),
    (6, 0x04),
    (7, 0x20),
    (8, 0x40),
];

pub fn decode_oem_fan_mode(bits: u8) -> Result<u8, String> {
    OEM_FAN_MODES
        .into_iter()
        .find_map(|(mode, reported)| (bits == reported).then_some(mode))
        .ok_or_else(|| format!("未知 EC 风扇档位位图 {bits:#04x}"))
}

pub fn oem_fan_mode_bits(mode: u8) -> Option<u8> {
    OEM_FAN_MODES
        .into_iter()
        .find_map(|(known, bits)| (mode == known).then_some(bits))
}

pub fn validate_oem_curve(input: &OemFanCurveInput) -> Result<(), String> {
    let (temps, duties) = input.positions();
    if temps.iter().chain(&duties).any(|v| !v.is_finite()) {
        return Err("曲线包含无效数值".into());
    }
    if temps[0] < 0.0 || temps[3] > 100.0 || duties[0] < 0.0 || duties[3] > 100.0 {
        return Err("温度和风扇强度须在 0–100 范围内".into());
    }
    if duties[1] < MIN_DUTY_PCT || input.points.d1.is_some_and(|d1| d1 < MIN_DUTY_PCT) {
        return Err("调整后的风扇强度最低为 20%".into());
    }
    if temps
        .windows(2)
        .any(|pair| pair[0] >= pair[1] || pair[0].round() >= pair[1].round())
        || duties
            .windows(2)
            .any(|pair| pair[0] >= pair[1] || oem_duty_byte(pair[0]) >= oem_duty_byte(pair[1]))
    {
        return Err("温度和风扇强度在固件整数精度下须逐点递增".into());
    }
    Ok(())
}

/// 固件表依次存放四个温度、四个强度和三个大端斜率。
pub fn oem_curve_row(input: &OemFanCurveInput) -> OemCurveRow {
    let (temps, duties) = input.positions();
    let temperatures = temps.map(|temp| temp.round());
    let strengths = duties.map(oem_duty_byte);
    let mut row = [0; 14];
    row[..4].copy_from_slice(&temperatures.map(|temp| temp as u8));
    row[4..8].copy_from_slice(&strengths);
    for segment in 0..3 {
        let slope = ((f64::from(strengths[segment + 1]) - f64::from(strengths[segment])) * 16.0
            / (temperatures[segment + 1] - temperatures[segment]))
            .round_ties_even() as u16;
        let start = 8 + segment * 2;
        row[start..start + 2].copy_from_slice(&slope.to_be_bytes());
    }
    row
}

/// 组装 page4 持久化扇区中某风扇（CPU/GPU1/GPU2）的可调点字段。
/// 返回 (duty 区间起点, temp 区间起点, slope 区间起点)，占位与 OEM SetFanInfo 一致：
/// CPU [16..33]、GPU1 [34..51]、GPU2 [52..69]。
pub fn oem_page4_offsets(fan_index: usize) -> (usize, usize, usize) {
    let base = 16 + fan_index * 18;
    (base, base + 6, base + 12)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn curve() -> FanCurve {
        FanCurve::new(
            vec![
                CurvePoint {
                    temp_c: 40.0,
                    duty_pct: 20.0,
                },
                CurvePoint {
                    temp_c: 60.0,
                    duty_pct: 50.0,
                },
                CurvePoint {
                    temp_c: 80.0,
                    duty_pct: 100.0,
                },
            ],
            2.0,
            10.0,
        )
    }

    #[test]
    fn interpolate_linear_segments() {
        let c = curve();
        assert_eq!(c.interpolate(40.0), 20.0);
        assert_eq!(c.interpolate(50.0), 35.0);
        assert_eq!(c.interpolate(60.0), 50.0);
        assert_eq!(c.interpolate(70.0), 75.0);
        assert_eq!(c.interpolate(90.0), 100.0);
        assert_eq!(c.interpolate(30.0), 20.0); // 低于首点取首点
    }

    #[test]
    fn new_clamps_duty_and_sorts() {
        let c = FanCurve::new(
            vec![
                CurvePoint {
                    temp_c: 80.0,
                    duty_pct: 100.0,
                },
                CurvePoint {
                    temp_c: 40.0,
                    duty_pct: 5.0,
                }, // 低于下限 → 20
            ],
            2.0,
            10.0,
        );
        assert_eq!(c.points[0].temp_c, 40.0);
        assert_eq!(c.points[0].duty_pct, 20.0);
        assert_eq!(c.points[1].temp_c, 80.0);
    }

    #[test]
    fn evaluate_ramp_limits_step() {
        let c = curve();
        // 目标 100，上次 20，限速 10%/s → 30
        assert_eq!(c.evaluate(90.0, 20.0, 1.0), 30.0);
        // dt 越小步进越小
        assert_eq!(c.evaluate(90.0, 20.0, 0.5), 25.0);
    }

    #[test]
    fn evaluate_thermal_fuse() {
        let c = curve();
        let fused = c.evaluate(96.0, 20.0, 0.001);
        assert_eq!(fused, 100.0);
    }

    #[test]
    fn evaluate_hysteresis_holds_duty() {
        let c = curve();
        // 上次输出 50（对应 60°C 交点），温度降到 58.5（回落 < 2°C 滞后）→ 维持 50
        assert_eq!(c.evaluate(58.5, 50.0, 100.0), 50.0);
        // 温度回落超过滞后 → 允许下降
        let released = c.evaluate(57.0, 50.0, 100.0);
        assert!(released < 50.0);
    }

    #[test]
    fn evaluate_duty_floor() {
        let c = curve();
        // 任何情况输出都 ≥ 20
        assert_eq!(c.evaluate(20.0, 20.0, 100.0), 20.0);
    }

    fn oem_input(t1: f64, d1: f64, t2: f64, d2: f64, t3: f64, d3: f64) -> OemFanCurveInput {
        OemFanCurveInput {
            anchors: OemFanAnchors {
                t1,
                d1,
                t4: 100.0,
                d4: 100.0,
            },
            points: OemCurvePoints {
                t2,
                d2,
                t3,
                d3,
                ..Default::default()
            },
        }
    }

    #[test]
    fn validate_rejects_non_increasing() {
        let ok = oem_input(40.0, 20.0, 55.0, 40.0, 70.0, 60.0);
        assert!(validate_oem_curve(&ok).is_ok());
        // T2 ≤ T1 拒绝
        assert!(validate_oem_curve(&oem_input(40.0, 20.0, 40.0, 40.0, 70.0, 60.0)).is_err());
        // D3 ≥ 100 拒绝（D4 固定 100，需严格递增）
        assert!(validate_oem_curve(&oem_input(40.0, 20.0, 55.0, 40.0, 70.0, 100.0)).is_err());
    }

    #[test]
    fn complete_row_uses_adjusted_endpoints_with_firmware_slope_byte_order() {
        let mut input = oem_input(55.0, 28.0, 60.0, 35.0, 80.0, 45.0);
        input.anchors.t4 = 99.0;
        input.points.t1 = Some(54.0);
        input.points.d1 = Some(29.0);
        input.points.t4 = Some(98.0);
        assert!(validate_oem_curve(&input).is_ok());
        assert_eq!(
            &oem_curve_row(&input),
            &[54, 60, 80, 98, 74, 89, 115, 255, 0, 40, 0, 21, 0, 124]
        );
        input.points.t4 = Some(80.0);
        assert!(validate_oem_curve(&input).is_err());
    }

    #[test]
    fn page4_offsets_layout() {
        let (d, t, s) = oem_page4_offsets(0);
        assert_eq!((d, t, s), (16, 22, 28));
        let (d, t, s) = oem_page4_offsets(1);
        assert_eq!((d, t, s), (34, 40, 46));
        let (d, t, s) = oem_page4_offsets(2);
        assert_eq!((d, t, s), (52, 58, 64));
    }

    #[test]
    fn duty_midpoints_match_dotnet_rounding() {
        assert_eq!(oem_duty_byte(30.0), 76);
        assert_eq!(oem_duty_byte(50.0), 128);
        assert_eq!(oem_duty_byte(70.0), 178);
    }
    #[test]
    fn tachometer_matches_oem_display_instead_of_raw_counter() {
        assert_eq!(oem_tachometer_rpm(0), 0.0);
        assert_eq!(oem_tachometer_rpm(474), 4549.0);
        assert_eq!(oem_tachometer_rpm(473), 4559.0);
        assert_eq!(oem_tachometer_rpm(480), 4492.0);
    }
}
