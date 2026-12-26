# Run from the installed Map Atlas directory on the Foundry host.
$ErrorActionPreference = 'Stop'
$failed = 0
$built = 0
$dataRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$collection = Join-Path $dataRoot 'Atlas\Maps\Czepeku'
foreach ($manifest in Get-ChildItem -LiteralPath $collection -Filter module.json -File -Recurse) {
    $temp = $null
    try {
        $root = $manifest.DirectoryName
        $prefix = $root + [IO.Path]::DirectorySeparatorChar
        $data = Get-Content -Raw -LiteralPath $manifest.FullName -Encoding UTF8 | ConvertFrom-Json
        $packs = @{}
        foreach ($pack in $data.packs) {
            if (($pack.type -ne 'Scene') -and ($pack.entity -ne 'Scene')) { continue }
            $key = ($pack.path -replace '^\.?/','').TrimEnd('/')
            $path = [IO.Path]::GetFullPath((Join-Path $root $key))
            if (!$path.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw "Invalid pack path: $key" }
            $dir = $path -replace '\.db$',''
            $hasCurrent = Test-Path -LiteralPath (Join-Path $dir 'CURRENT') -PathType Leaf
            if (!$hasCurrent -and (Test-Path -LiteralPath $path -PathType Leaf) -and $path.EndsWith('.db',[StringComparison]::OrdinalIgnoreCase)) {
                $packs[$key] = @{ text = [IO.File]::ReadAllText($path) }
                continue
            }
            $current = [IO.File]::ReadAllText((Join-Path $dir 'CURRENT')).Trim()
            if ($current -notmatch '^MANIFEST-\d+$') { throw "Invalid CURRENT in $dir" }
            $files = @{}
            foreach ($file in Get-ChildItem -LiteralPath $dir -File) {
                if ($file.Name -eq 'CURRENT' -or $file.Name -eq $current -or $file.Name -match '^\d+\.(ldb|sst|log)$') {
                    $files[$file.Name] = [Convert]::ToBase64String([IO.File]::ReadAllBytes($file.FullName))
                }
            }
            if (!$files.ContainsKey($current)) { throw "Missing $current" }
            $packs[$key] = @{ files = $files }
        }
        if (!$packs.Count) { continue }
        $target = Join-Path $root 'map-atlas-scene-index.json'
        $temp = $target + '.' + [guid]::NewGuid() + '.tmp'
        $json = @{ format = 1; packs = $packs } | ConvertTo-Json -Depth 5 -Compress
        [IO.File]::WriteAllText($temp,$json,(New-Object System.Text.UTF8Encoding($false)))
        if ([IO.File]::Exists($target)) { [IO.File]::Replace($temp,$target,[System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($temp,$target) }
        $built++
        Write-Host "OK  $root"
    } catch {
        $failed++
        Write-Warning ($manifest.FullName + ': ' + $_.Exception.Message)
    } finally {
        if ($temp -and [IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
    }
}
Write-Host "Indexed: $built. Errors: $failed."
if ($failed) { exit 1 }
