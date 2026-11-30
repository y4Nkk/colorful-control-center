$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$fields = @('arpOffload', 'd0PacketCoalescing', 'selectiveSuspend', 'deviceSleepOnDisconnect',
    'nsOffload', 'rsnRekeyOffload', 'wakeOnMagicPacket', 'wakeOnPattern')
$request = ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
function Identity($adapter) {
    @{
        instance = ([string]$adapter.InterfaceGuid).Trim('{}').ToLowerInvariant()
        pnpId = [string]$adapter.PnPDeviceID
        driver = ([string]$adapter.DriverName + ' ' + [string]$adapter.DriverVersionString).Trim()
    }
}
function SettingState($value) {
    switch ([string]$value) {
        { $_ -in @('Enabled', '2') } { $true }
        { $_ -in @('Disabled', '1') } { $false }
        default { $null }
    }
}
function Policy($adapter) {
    $description = [WildcardPattern]::Escape($adapter.InterfaceDescription)
    $policies = @(Get-NetAdapterPowerManagement -InterfaceDescription $description -IncludeHidden)
    if ($policies.Count -ne 1) { throw 'Windows did not return a unique power policy for the selected adapter.' }
    $policy = $policies[0]
    if ((SettingState $policy.AllowComputerToTurnOffDevice) -ne $true) {
        throw 'Windows has not enabled power management for the selected adapter.'
    }
    $policy
}
try {
    $env:PSModulePath = Join-Path $PSHOME 'Modules'
    Import-Module (Join-Path $PSHOME 'Modules\NetAdapter\NetAdapter.psd1') -ErrorAction Stop
    $adapters = @(Get-NetAdapter -Physical -IncludeHidden)
    if ($request.kind -eq 'read') {
        $result = foreach ($adapter in $adapters) {
            $identity = Identity $adapter
            if (($request.instance -and $identity.instance -ne $request.instance) -or
                -not $identity.instance -or -not $identity.pnpId -or -not $identity.driver) { continue }
            $policy = $null
            $issue = $null
            try { $policy = Policy $adapter } catch { $issue = $_.Exception.Message }
            $values = @{}
            foreach ($field in $fields) {
                $values[$field] = SettingState $policy.$field
            }
            @{ identity = $identity; name = $adapter.Name; values = $values; readIssue = $issue }
        }
        [Console]::Write((ConvertTo-Json -InputObject @($result | Where-Object { $_ -ne $null }) -Depth 6 -Compress))
        exit 0
    }
    $matched = @($adapters | Where-Object {
        $identity = Identity $_
        $identity.instance -ceq $request.identity.instance -and
        $identity.pnpId -ceq $request.identity.pnpId -and $identity.driver -ceq $request.identity.driver
    })
    if ($matched.Count -ne 1) { throw 'The selected adapter or driver has changed.' }
    if ($request.kind -eq 'set') {
        $policy = Policy $matched[0]
        $setting = @{ InputObject = $policy; Confirm = $false }
        foreach ($change in $request.changes) {
            $field = [string]$change.field
            if ($fields -notcontains $field -or $setting.ContainsKey($field)) { throw 'Invalid adapter setting.' }
            $before = SettingState $policy.$field
            if ($null -eq $before -or $before -ne $change.before) { throw 'The driver or its current settings have changed.' }
            $setting[$field] = if ($change.target -eq $true) { 'Enabled' } else { 'Disabled' }
        }
        Set-NetAdapterPowerManagement @setting
    } else {
        throw 'Invalid adapter operation.'
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
