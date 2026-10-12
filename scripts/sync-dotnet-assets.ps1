# Собирает JS-библиотеку и копирует её в static web assets пакета Cades.Browser.Blazor.
$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$target = Join-Path $root 'dotnet\src\Cades.Browser.Blazor\wwwroot'

Push-Location $root
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw 'npm run build завершился с ошибкой' }
} finally { Pop-Location }

Copy-Item (Join-Path $root 'dist\*.js') $target -Force
Copy-Item (Join-Path $root 'vendor\cadesplugin_api.js') $target -Force
Write-Host "Скопировано в $target"
