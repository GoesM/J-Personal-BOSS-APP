param([Parameter(Mandatory)][string]$Executable)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
if ($exe.PSIsContainer -or $exe.Extension -ne '.exe') {
    throw "Expected a packaged Windows executable: $Executable"
}

$release = $exe.Directory.Parent.FullName
$shortcut = Join-Path $release ($exe.BaseName + '.lnk')
$temporary = Join-Path $release ([guid]::NewGuid().ToString() + '.lnk')
$shell = New-Object -ComObject WScript.Shell
try {
    $link = $shell.CreateShortcut($temporary)
    $link.TargetPath = $exe.FullName
    $link.WorkingDirectory = $exe.DirectoryName
    $icon = Join-Path $exe.DirectoryName 'resources/app/src/team-icons/INTJ.ico'
    if ([IO.File]::Exists($shortcut)) {
        $previousIcon = ($shell.CreateShortcut($shortcut).IconLocation -replace ',\s*-?\d+$','').Trim('"')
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
            if (!$old -or ![IO.Path]::IsPathRooted($old)) { continue }
            $dir = [IO.Path]::GetDirectoryName($old)
            if ($old -ne $shortcut -and !(
                [IO.Path]::GetFileName($old) -eq $exe.Name -and
                [IO.Path]::GetFileName($dir) -match '^windows-\d+\.\d+\.\d+$' -and
                [IO.Path]::GetDirectoryName($dir) -eq $release
            )) { continue }
            $entry.TargetPath = $exe.FullName
            $entry.WorkingDirectory = $exe.DirectoryName
            $entry.IconLocation = $icon + ',0'
            $entry.Save()
            if ($shell.CreateShortcut($item.FullName).TargetPath -ne $exe.FullName) { throw 'Desktop shortcut verification failed' }
            $updated++
        }
    }
    Write-Output "Matching desktop shortcuts updated: $updated"
} finally {
    if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
}
