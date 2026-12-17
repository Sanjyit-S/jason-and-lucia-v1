$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if (!(Test-Path .venv/Scripts/python.exe)) { python -m venv .venv }
if ($LASTEXITCODE) { throw 'Python 3.10 to 3.13 is required.' }
.venv/Scripts/python.exe -m pip install kokoro-onnx==0.5.0
if ($LASTEXITCODE) { throw 'Voice dependencies failed.' }
New-Item -ItemType Directory -Path models -Force | Out-Null
function Get-VoiceAsset($file,$source,$digest) {
    $target=Join-Path models $file
    if ((Test-Path $target) -and (Get-FileHash $target).Hash -eq $digest) { return }
    curl.exe -fLsS --retry 2 -o "$target.part" "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/$source"
    if ($LASTEXITCODE -or (Get-FileHash "$target.part").Hash -ne $digest) { throw "Cannot verify $source" }
    Move-Item -LiteralPath "$target.part" -Destination $target -Force
}
Get-VoiceAsset 'voices.bin' 'voices-v1.0.bin' 'BCA610B8308E8D99F32E6FE4197E7EC01679264EFED0CAC9140FE9C29F1FBF7D'
Get-VoiceAsset 'kokoro.onnx' 'kokoro-v1.0.onnx' '7D5DF8ECF7D4B1878015A32686053FD0EEBE2BC377234608764CC0EF3636A6C5'
.venv/Scripts/python.exe voice.py --check
if ($LASTEXITCODE) { throw 'Voice test failed.' }
