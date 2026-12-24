param(
  [ValidateSet('local','live','mobile','network','review')][string]$Mode='local',
  [ValidateRange(1,100)][int]$Runs=9,
  [ValidateRange(8,120)][int]$Seconds=15
)
$ErrorActionPreference='Stop'
$previous=$env:NODE_PATH
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $bundled=Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
  if(Test-Path (Join-Path $bundled 'playwright')) { $env:NODE_PATH=(@($previous,$bundled) | Where-Object {$_}) -join [IO.Path]::PathSeparator }
  if($Mode -eq 'review') {
    opencode run --standalone --title 'Rooftop QA' 'Read docs/OPENCODE_QA.md and execute its local review now. Report in English.'
    if($LASTEXITCODE){throw 'OpenCode failed'}
  } elseif($Mode -in 'mobile','network'){
    $suite=if($Mode -eq 'mobile'){'tests/phase7.cjs'}else{'tests/phase6.cjs'}
    node $suite
    if($LASTEXITCODE){throw "Failed $suite"}
  } else {
    if($Mode -eq 'live' -and !$PSBoundParameters.ContainsKey('Runs')){$Runs=3}
    if($Mode -eq 'live' -and ($Runs -gt 3 -or $Seconds -gt 30)){throw 'Live smoke limit is three rooms and 30 seconds each.'}
    $dir=$null
    node scripts/playtest.cjs $Mode $Runs $Seconds | ForEach-Object {
      if($_ -match '^Evidence (.+)$'){$dir=$Matches[1]}
      Write-Output $_
    }
    if($LASTEXITCODE -or !$dir){throw "Incomplete campaign. Inspect $dir"}
    node scripts/check_playtest.cjs "$dir"
    if($LASTEXITCODE){throw "Evidence mismatch in $dir"}
  }
} finally {Pop-Location; $env:NODE_PATH=$previous}
