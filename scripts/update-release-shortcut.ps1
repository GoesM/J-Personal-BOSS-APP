param(
    [Parameter(Mandatory)][string]$Executable,
    [string[]]$Desktops = @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('CommonDesktopDirectory')),
    [string]$IconCache = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'J-Personal-BOSS-APP\ShortcutIcons'),
    [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Executable
if ($exe.PSIsContainer -or $exe.Name -ne 'J人-团队APP.exe' -or $exe.Directory.Name -notmatch '^windows-\d+\.\d+\.\d+$') {
    throw "Expected a packaged Windows executable: $Executable"
}

$release = $exe.Directory.Parent.FullName
$shortcut = Join-Path $release ($exe.BaseName + '.lnk')
$names = @($exe.BaseName, '小老板APP', 'J人-老板APP', 'J人团队Leader')
$roots = @($release)
$checkout = $exe.Directory.Parent.Parent
if ($checkout.Name -in @('团队APP', '小老板APP')) {
    foreach ($name in @('小老板APP', '团队leader程序')) {
        $previous = Join-Path $checkout.Parent.FullName $name
        # Only follow a rename if the old checkout no longer exists.
        if (!(Test-Path -LiteralPath $previous)) { $roots += Join-Path $previous 'release' }
    }
}
function Test-AppTarget([string]$target, [bool]$desktop) {
    if (!$target -or ![IO.Path]::IsPathRooted($target)) { return $false }
    $dir = [IO.Path]::GetDirectoryName($target)
    if ([IO.Path]::GetFileNameWithoutExtension($target) -notin $names) { return $false }
    if ($desktop -and [IO.Path]::GetExtension($target) -eq '.lnk' -and $dir -in $roots) {
        return ($target -in $releaseLinks -or !(Test-Path -LiteralPath $target))
    }
    return ([IO.Path]::GetExtension($target) -eq '.exe' -and
            [IO.Path]::GetFileName($dir) -match '^windows-\d+\.\d+\.\d+$' -and
            [IO.Path]::GetDirectoryName($dir) -in $roots)
}
function Get-IconPath($link) {
    return ($link.IconLocation -replace ',\s*-?\d+$','').Trim('"')
}
function Get-IconDigest([string]$file) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($file))).Replace('-', '') }
    finally { $sha.Dispose() }
}
function Get-DesktopIcon([string]$sourcePath) {
    # Desktop icons must survive release rotation. A changed image gets a
    # different shell cache key while keeping the persona as the file name.
    $hash = Get-IconDigest $sourcePath
    $folder = Join-Path $IconCache $hash.Substring(0,16)
    [void][IO.Directory]::CreateDirectory($folder)
    $cached = Join-Path $folder ([IO.Path]::GetFileName($sourcePath))
    if (![IO.File]::Exists($cached)) { [IO.File]::Copy($sourcePath, $cached) }
    if ((Get-IconDigest $cached) -ne $hash) {
        $tempIcon = Join-Path $folder ([guid]::NewGuid().ToString() + '.tmp')
        try {
            [IO.File]::Copy($sourcePath, $tempIcon)
            [IO.File]::Replace($tempIcon, $cached, [System.Management.Automation.Language.NullString]::Value)
        } finally {
            if ([IO.File]::Exists($tempIcon)) { [IO.File]::Delete($tempIcon) }
        }
    }
    return $cached
}
if (!('TeamApp.ShellNotify' -as [type])) {
    Add-Type -Namespace TeamApp -Name ShellNotify -MemberDefinition @'
    [System.Runtime.InteropServices.DllImport("shell32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode, ExactSpelling=true)]
    public static extern void SHChangeNotify(int change, uint flags, string path, System.IntPtr unused);
'@
}

# Plan all renames before writing. Keep custom desktop names and prefer an
# already migrated shortcut over any older copies in the same directory.
$shell = New-Object -ComObject WScript.Shell
$links = [ordered]@{}
$links[$shortcut] = $null
$obsolete = @()
$releaseLinks = @()
$previousIcon = $null
foreach ($folder in (@($release) + $Desktops | Select-Object -Unique)) {
    if (!$folder -or !(Test-Path -LiteralPath $folder -PathType Container)) { continue }
    $desktop = $folder -ne $release
    foreach ($item in Get-ChildItem -LiteralPath $folder -Filter '*.lnk' -File -Force) {
        if (!$desktop -and $item.BaseName -notin $names) { continue }
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        try {
            $entry = $shell.CreateShortcut($item.FullName)
            if (!(Test-AppTarget $entry.TargetPath $desktop)) { continue }
            $iconName = [IO.Path]::GetFileName((Get-IconPath $entry))
        } catch { continue }
        if (!$desktop) { $releaseLinks += $item.FullName }
        if ($iconName -notmatch '^[EI][NS][FT][JP]\.ico$') { $iconName = $null }
        if (!$previousIcon -and $iconName) { $previousIcon = $iconName }
        $dest = if ($item.BaseName -in $names) { Join-Path $folder ($exe.BaseName + '.lnk') } else { $item.FullName }
        if ($dest -ne $item.FullName) { $obsolete += $item.FullName }
        if (!$links[$dest] -or $dest -eq $item.FullName) {
            $links[$dest] = [pscustomobject]@{ Path = $item.FullName; Icon = $iconName }
        }
    }
}
foreach ($dest in $links.Keys) {
    if ((Test-Path -LiteralPath $dest) -and $links[$dest].Path -ne $dest) { throw "Shortcut name already in use: $dest" }
}
$defaultIcon = $links[$shortcut].Icon
if (!$defaultIcon) { $defaultIcon = $previousIcon }
if (!$defaultIcon) { $defaultIcon = 'INTJ.ico' }
foreach ($dest in $links.Keys) {
    $source = $links[$dest]
    $iconName = if ($source.Icon) { $source.Icon } else { $defaultIcon }
    $icon = Join-Path $exe.DirectoryName ('resources\app\src\team-icons\' + $iconName)
    if (!(Test-Path -LiteralPath $icon -PathType Leaf)) { throw "Missing shortcut icon: $icon" }
    # Keep release and shared desktop links independent of any one user.
    if ($dest -ne $shortcut -and [IO.Path]::GetDirectoryName($dest) -ne [Environment]::GetFolderPath('CommonDesktopDirectory')) {
        $icon = Get-DesktopIcon $icon
    }
    $temporary = Join-Path ([IO.Path]::GetDirectoryName($dest)) ([guid]::NewGuid().ToString() + '.lnk')
    try {
        $fresh = $Rebuild -and $source -and ([IO.Path]::GetFileNameWithoutExtension($dest) -eq $exe.BaseName)
        if ($source -and !$fresh) { [IO.File]::Copy($source.Path, $temporary) }
        $link = $shell.CreateShortcut($temporary)
        if ($fresh) {
            $original = $shell.CreateShortcut($source.Path)
            $link.Arguments = $original.Arguments
            $link.Description = $original.Description
            $link.WindowStyle = $original.WindowStyle
            if ($original.Hotkey) { $link.Hotkey = $original.Hotkey }
        }
        $link.TargetPath = $exe.FullName
        $link.WorkingDirectory = $exe.DirectoryName
        $link.IconLocation = $icon + ',0'
        $link.Save()
        $saved = $shell.CreateShortcut($temporary)
        if ($saved.TargetPath -ne $exe.FullName -or $saved.WorkingDirectory -ne $exe.DirectoryName -or (Get-IconPath $saved) -ne $icon) {
            throw "Shortcut verification failed: $temporary"
        }
        if ($source.Path -eq $dest) {
            [IO.File]::Replace($temporary, $dest, [System.Management.Automation.Language.NullString]::Value)
        } else {
            [IO.File]::Move($temporary, $dest)
        }
        # Saving the temporary path alone doesn't invalidate the final icon.
        # SHCNE_UPDATEITEM, SHCNF_PATHW | SHCNF_FLUSH.
        [TeamApp.ShellNotify]::SHChangeNotify(0x2000, 0x1005, $dest, [IntPtr]::Zero)
    } finally {
        if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
    }
}
foreach ($old in $obsolete) { [IO.File]::Delete($old) }
Write-Output $shortcut
Write-Output "Matching desktop shortcuts updated: $($links.Count - 1)"
