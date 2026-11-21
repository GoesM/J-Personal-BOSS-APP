param(
    [Parameter(Mandatory)][string]$SourceDirectory,
    [Parameter(Mandatory)][string]$ArchivePath
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $SourceDirectory, $ArchivePath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false, [System.Text.Encoding]::UTF8
)
