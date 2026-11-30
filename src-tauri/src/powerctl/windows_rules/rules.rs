use super::*;

#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Rules {
    pub schedule: Option<Schedule>,
    pub ac: Option<SchemeId>,
    pub battery: Option<SchemeId>,
    pub resume: Option<SchemeId>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Schedule {
    pub plan: SchemeId,
    pub weekdays: Vec<u8>,
    pub start_minute: u16,
    pub end_minute: u16,
    pub battery_at_most: Option<u8>,
}

impl Rules {
    pub fn is_empty(&self) -> bool {
        self.schedule.is_none()
            && self.ac.is_none()
            && self.battery.is_none()
            && self.resume.is_none()
    }

    pub fn introduces_action(&self, before: &Self) -> bool {
        self.schedule.is_some() && self.schedule != before.schedule
            || [
                (self.ac, before.ac),
                (self.battery, before.battery),
                (self.resume, before.resume),
            ]
            .into_iter()
            .any(|(target, original)| target.is_some() && target != original)
    }

    pub fn validate(&self) -> Result<()> {
        if let Some(schedule) = &self.schedule {
            ensure!(
                !schedule.weekdays.is_empty()
                    && schedule.weekdays.iter().all(|day| *day < 7)
                    && schedule.weekdays.windows(2).all(|days| days[0] < days[1]),
                "请选择有效的星期"
            );
            ensure!(
                schedule.start_minute < 1440
                    && schedule.end_minute < 1440
                    && schedule.start_minute != schedule.end_minute,
                "请选择不同的开始与结束时间"
            );
            ensure!(
                schedule
                    .battery_at_most
                    .is_none_or(|value| (1..=100).contains(&value)),
                "电量条件须在 1% 到 100% 之间"
            );
        }
        Ok(())
    }

    pub fn check_targets(&self, exists: impl Fn(SchemeId) -> bool) -> Result<()> {
        self.validate()?;
        for id in [
            self.ac,
            self.battery,
            self.resume,
            self.schedule.as_ref().map(|schedule| schedule.plan),
        ]
        .into_iter()
        .flatten()
        {
            ensure!(exists(id), "电源规则引用了不存在的计划");
        }
        Ok(())
    }

    pub fn source_target(&self, source: Option<Source>) -> Option<SchemeId> {
        match source {
            Some(Source::Ac) => self.ac,
            Some(Source::Battery) => self.battery,
            _ => None,
        }
    }
}

impl Schedule {
    pub fn matches(&self, day: u8, minute: u16, battery: Option<u8>) -> bool {
        if self
            .battery_at_most
            .is_some_and(|limit| battery.is_none_or(|value| value > limit))
        {
            return false;
        }
        if self.start_minute < self.end_minute {
            self.weekdays.contains(&day) && (self.start_minute..self.end_minute).contains(&minute)
        } else {
            (self.weekdays.contains(&day) && minute >= self.start_minute)
                || (self.weekdays.contains(&((day + 6) % 7)) && minute < self.end_minute)
        }
    }
}
