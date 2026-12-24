param(
  [string]$Config = "$PSScriptRoot\mi-toolbox.config.json",
  [switch]$ReviewOnly
)
$cmd = if ($ReviewOnly) { "review-only" } else { "start" }
node "$PSScriptRoot\engine.mjs" $cmd --config $Config
