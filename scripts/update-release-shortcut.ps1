param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
if ($exe.PSIsContainer -or $exe.Extension -ne '.exe') {
    throw "Expected a packaged Windows executable: $Executable"
}

$release = $exe.Directory.Parent.FullName
$shortcut = Join-Path $release ($exe.BaseName + '.lnk')
$oldName = 'J人团队Leader'
$legacyShortcut = Join-Path $release ($oldName + '.lnk')
$roots = @($release)
$checkout = $exe.Directory.Parent.Parent
if ($checkout.Name -eq '小老板APP') {
    $oldCheckout = Join-Path $checkout.Parent.FullName '团队leader程序'
    if (!(Test-Path -LiteralPath $oldCheckout)) { $roots += Join-Path $oldCheckout 'release' }
}
function Test-AppTarget([string]$target) {
    if (!$target -or ![IO.Path]::IsPathRooted($target)) { return $false }
    $dir = [IO.Path]::GetDirectoryName($target)
    $name = [IO.Path]::GetFileName($target)
    if ($name -in @(($exe.BaseName + '.lnk'), ($oldName + '.lnk')) -and $dir -in $roots) { return $true }
    return ($name -in @($exe.Name, ($oldName + '.exe')) -and
            [IO.Path]::GetFileName($dir) -match '^windows-\d+\.\d+\.\d+$' -and
            [IO.Path]::GetDirectoryName($dir) -in $roots)
}
$temporary = Join-Path $release ([guid]::NewGuid().ToString() + '.lnk')
$shell = New-Object -ComObject WScript.Shell
try {
    $link = $shell.CreateShortcut($temporary)
    $link.TargetPath = $exe.FullName
    $link.WorkingDirectory = $exe.DirectoryName
    $icon = Join-Path $exe.DirectoryName 'resources/app/src/team-icons/INTJ.ico'
    $knownLegacy = [IO.File]::Exists($legacyShortcut) -and (Test-AppTarget ($shell.CreateShortcut($legacyShortcut).TargetPath))
    $previousShortcut = if ([IO.File]::Exists($shortcut)) { $shortcut } elseif ($knownLegacy) { $legacyShortcut }
    if ($previousShortcut) {
        $previousIcon = ($shell.CreateShortcut($previousShortcut).IconLocation -replace ',\s*-?\d+$','').Trim('"')
        if ([IO.Path]::GetFileName($previousIcon) -match '^[EI][NS][FT][JP]\.ico$') {
            $icon = Join-Path $exe.DirectoryName ('resources/app/src/team-icons/' + [IO.Path]::GetFileName($previousIcon))
        }
    }
    if (!(Test-Path -LiteralPath $icon -PathType Leaf)) { throw "Missing shortcut icon: $icon" }
    $link.IconLocation = $icon + ',0'
    $link.Save()

    $saved = $shell.CreateShortcut($temporary)
    if ($saved.TargetPath -ne $exe.FullName -or $saved.WorkingDirectory -ne $exe.DirectoryName) {
        throw "Shortcut verification failed: $temporary"
    }
    if ([IO.File]::Exists($shortcut)) {
        [IO.File]::Replace($temporary, $shortcut, [System.Management.Automation.Language.NullString]::Value)
    } else {
        [IO.File]::Move($temporary, $shortcut)
    }
    Write-Output $shortcut
    $desktops = @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('CommonDesktopDirectory')) | Select-Object -Unique
    $updated = 0
    foreach ($desktop in $desktops) {
        if (!$desktop -or !(Test-Path -LiteralPath $desktop -PathType Container)) { continue }
        foreach ($item in Get-ChildItem -LiteralPath $desktop -Filter '*.lnk' -File) {
            $entry = $shell.CreateShortcut($item.FullName)
            $old = $entry.TargetPath
            if (!(Test-AppTarget $old)) { continue }
            $entry.TargetPath = $exe.FullName
            $entry.WorkingDirectory = $exe.DirectoryName
            $entry.IconLocation = $icon + ',0'
            $entry.Save()
            if ($shell.CreateShortcut($item.FullName).TargetPath -ne $exe.FullName) { throw 'Desktop shortcut verification failed' }
            if ($item.BaseName -in @($oldName,$exe.BaseName)) {
                $newPath = Join-Path $desktop 'J人-老板APP.lnk'
                if (Test-Path -LiteralPath $newPath) {
                    if (!(Test-AppTarget ($shell.CreateShortcut($newPath).TargetPath))) { throw "Desktop name already in use: $newPath" }
                    [IO.File]::Replace($item.FullName, $newPath, [System.Management.Automation.Language.NullString]::Value)
                } else { [IO.File]::Move($item.FullName, $newPath) }
            }
            $updated++
        }
    }
    if ($knownLegacy) { [IO.File]::Delete($legacyShortcut) }
    Write-Output "Matching desktop shortcuts updated: $updated"
} finally {
    if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
}
