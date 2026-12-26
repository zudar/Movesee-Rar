# 一键打出 NSIS 安装包：dist\MoveSee-Rar-Setup-<版本>.exe
# 用法（在项目根目录）：powershell -ExecutionPolicy Bypass -File tools\build-installer.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'

# Windows PowerShell 5.1 的 ConvertFrom-Json 读中文 UTF-8 会报错，改由 node 取值
$ver = (node -p "require('./package.json').version").Trim()
$product = (node -p "require('./package.json').productName").Trim()
$desc = (node -p "require('./package.json').description").Trim()
$authorName = (node -p "require('./package.json').author.name").Trim()
$copyright = (node -p "require('./package.json').build.copyright").Trim()

if (-not (Test-Path 'build\app.ico')) {
  Write-Host '[1/4] 生成图标 build\app.ico'
  powershell -NoProfile -ExecutionPolicy Bypass -File tools\make-icon.ps1
}

Write-Host '[2/4] 打包应用目录 dist\win-unpacked'
npx electron-builder --dir
if ($LASTEXITCODE -ne 0) { throw 'electron-builder --dir 失败' }

Write-Host '[3/4] 写入 exe 图标与版本信息'
$rcedit = 'tools\rcedit-x64.exe'
$exe = "dist\win-unpacked\$product.exe"
. $rcedit $exe `
  --set-icon 'build\app.ico' `
  --set-version-string 'ProductName' $product `
  --set-version-string 'FileDescription' $desc `
  --set-version-string 'CompanyName' $authorName `
  --set-version-string 'LegalCopyright' $copyright `
  --set-version-string 'InternalName' $product `
  --set-file-version $ver `
  --set-product-version "$ver.0"
if ($LASTEXITCODE -ne 0) { throw 'rcedit 失败' }

Write-Host '[4/4] 生成 NSIS 安装程序'
$installer = "dist\MoveSee-Rar-Setup-$ver.exe"
if (Test-Path $installer) { Remove-Item $installer -Force }
npx electron-builder --prepackaged "dist\win-unpacked" --win nsis --x64
if ($LASTEXITCODE -ne 0) { throw '生成安装程序失败' }

$size = [math]::Round((Get-Item $installer).Length / 1MB, 1)
Write-Host "完成：$installer  ($size MB)"
