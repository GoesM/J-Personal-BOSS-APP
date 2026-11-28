param([Parameter(Mandatory)][string]$Version, [string]$Supersedes)
$ErrorActionPreference = 'Stop'
$release = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../release')).Path
$dirs = @(Get-ChildItem -LiteralPath $release -Directory | Where-Object { $_.Name -match '^windows-\d+\.\d+\.\d+$' } | Sort-Object { [version]$_.Name.Substring(8) } -Descending)
$candidates = @($dirs | Where-Object { $_.Name -ne "windows-$Supersedes" })
if (!$candidates.Count -or $candidates[0].Name -ne "windows-$Version") { throw 'Expected the new package to be the newest version.' }
function Assert-ReleaseChild($item) {
    $target = (Resolve-Path -LiteralPath $item.FullName).Path
    if ([IO.Path]::GetDirectoryName($target) -ne $release -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Unexpected release path: $target"
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$expired = @()
foreach ($dir in $dirs) {
    $v = $dir.Name.Substring(8)
    $archiveName = if ([version]$v -le [version]'1.0.0') { "J-Team-Leader-$v-win-x64.zip" } else { "J-Personal-BOSS-APP-$v-win-x64.zip" }
    $zip = Get-Item -LiteralPath (Join-Path $release $archiveName)
    Assert-ReleaseChild $dir
    Assert-ReleaseChild $zip
    if ($dir -in @($candidates | Select-Object -First 2)) { continue }
    $archive = [IO.Compression.ZipFile]::OpenRead($zip.FullName)
    try {
        $manifest = @{}
        foreach ($entry in $archive.Entries) { $manifest[$entry.FullName.Replace('/','\')] = $entry.Length }
        foreach ($item in Get-ChildItem -LiteralPath $dir.FullName -Force -Recurse) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked file in release: $($item.FullName)" }
            if ($item.PSIsContainer) { continue }
            $relative = $item.FullName.Substring($dir.FullName.Length + 1)
            if (!$manifest.ContainsKey($relative) -or $item.Length -ne $manifest[$relative]) { throw "Extra or modified file in release: $relative" }
        }
    } finally { $archive.Dispose() }
    $expired += $dir, $zip
}
foreach ($item in $expired) {
    Assert-ReleaseChild $item
    if ($item.PSIsContainer) { Remove-Item -LiteralPath $item.FullName -Force -Recurse }
    else { Remove-Item -LiteralPath $item.FullName -Force }
    Write-Output "Removed expired release artifact: $($item.Name)"
}
