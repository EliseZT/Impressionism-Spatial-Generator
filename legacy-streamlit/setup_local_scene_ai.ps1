$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { throw "Project Python environment not found: $python" }
$work = Join-Path $root 'work'
$tmp = Join-Path $work 'piptemp'
$src = Join-Path $work 'ml-sharp'
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$env:TEMP = $tmp
$env:TMP = $tmp
if (-not (Test-Path -LiteralPath (Join-Path $src 'pyproject.toml'))) {
    git clone --depth 1 https://github.com/apple-aiml-research/ml-sharp.git $src
}
& $python -m pip install --no-build-isolation -e $src 'transformers>=4.48,<5'
if ($LASTEXITCODE -ne 0) { throw 'Local scene AI dependencies did not install.' }
& $python -m pip show sharp transformers
Write-Host ''
Write-Host 'Local SHARP and Depth Anything libraries are ready.'
Write-Host 'The SHARP and Depth Anything model weights download on first use into local_models\.'
Write-Host 'For automatic painterly outpainting, also start ComfyUI locally at 127.0.0.1:8188 with a checkpoint installed.'
Write-Host 'Then restart the Jupyter launch cell so it starts the local scene service on port 8766.'
