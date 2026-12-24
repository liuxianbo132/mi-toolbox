param(
  [string]$Config = "$PSScriptRoot\mi-toolbox.config.json"
)
node "$PSScriptRoot\engine.mjs" resume --config $Config
