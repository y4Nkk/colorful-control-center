use super::*;

impl Preview {
    pub(super) fn values(&self) -> Values {
        self.values_for(self.core.preferences)
    }
    fn values_for(&self, preferences: [u8; 2]) -> Values {
        Values {
            turbo_fan: self.caps[0].then_some(preferences[0] == 1),
            dtt: self.caps[1].then_some(preferences[1] == 1),
        }
    }
    pub(super) fn target(&self, request: &Request) -> Result<(CoreSnapshot, Option<u8>)> {
        if !matches!(self.core.mode, 2 | 3) {
            bail!("请在性能模式或娱乐模式配置性能选项");
        }
        if request.quiet_fan.is_none() {
            request.values.validate()?;
        }
        let preferences = request
            .values
            .select(self.values())
            .preferences(self.core.preferences, self.caps)?;
        let command = option_command(
            self.core.mode,
            [
                u8::from(
                    request
                        .values
                        .turbo_fan
                        .unwrap_or(self.core.command & 0x40 != 0),
                ),
                u8::from(request.values.dtt.unwrap_or(self.core.command & 0x80 != 0)),
            ],
            self.runtime_options,
        );
        let uses_live = command != self.core.command
            || request.quiet_fan.is_some()
            || request.replace_custom_fan;
        if !revision_matches(&request.expected_revision, &self.revision, uses_live) {
            bail!("性能选项、模式、风扇或驱动状态已变化，请重新预览");
        }
        let fan = self.fan_target(command, request.quiet_fan)?;
        if request.replace_custom_fan {
            let mut expected = self.core.preferences;
            let turbo_handoff = self.core.mode == 3
                && self.runtime_options[0]
                && fan == Some(FAN_MODE_AUTO)
                && self.core.command & 0x40 == 0
                && preferences[0] == 1;
            if turbo_handoff {
                expected[0] = 1;
            } else if self.core.command & 0x40 != 0 && fan == Some(FAN_MODE_NOISELESS) {
                expected[0] = 0;
            }
            if self.fan != Some(FAN_MODE_CUSTOM)
                || fan.is_none()
                || !turbo_handoff && request.quiet_fan.is_none()
                || preferences != expected
            {
                bail!("自定义风扇切换目标已变化，请重新确认");
            }
        }
        if fan.is_some() && self.fan.is_none() {
            bail!("无法确认切换前的风扇档位，请重新读取");
        }
        if fan.is_some() && self.fan == Some(FAN_MODE_CUSTOM) && !request.replace_custom_fan {
            bail!("请先确认切换自定义固件风扇曲线");
        }
        if self.runtime_options[1]
            && command & 0x80 != 0
            && command != self.core.command
            && self.driver != Some(true)
        {
            bail!("未确认动态调校驱动，不能启用动态调校");
        }
        let core = CoreSnapshot {
            preferences,
            command,
            ..self.core
        };
        Ok((core, fan))
    }
    pub(super) fn fan_target(
        &self,
        command: u32,
        wanted: Option<QuietTarget>,
    ) -> Result<Option<u8>> {
        let turbo = command & 0x40 != 0;
        let turbo_changed = (command ^ self.core.command) & 0x40 != 0;
        if let Some(wanted) = wanted {
            let current = self
                .quiet_fan
                .as_ref()
                .ok_or_else(|| anyhow!("当前模式或固件未开放{NOISELESS_FAN_LABEL}"))?;
            if wanted != QuietTarget::Current && self.core.mode != 3 {
                bail!("仅娱乐模式可设置娱乐档寂静偏好");
            }
            let enabled = wanted != QuietTarget::EntertainmentOff;
            if enabled && turbo {
                bail!("风扇加速与{NOISELESS_FAN_LABEL}不能同时开启");
            }
            let preference_changed = wanted != QuietTarget::Current && enabled != current.enabled;
            if preference_changed || turbo_changed || (enabled && !current.active) {
                return Ok(Some(if enabled {
                    FAN_MODE_NOISELESS
                } else {
                    FAN_MODE_AUTO
                }));
            }
        }
        Ok(turbo_changed.then_some(FAN_MODE_AUTO))
    }
}
