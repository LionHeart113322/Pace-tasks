$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = 'c:\Users\simon\Desktop\reminder app tasks'

function Backup-IfMissing([string]$file) {
  $src = Join-Path $root $file
  $bak = Join-Path $root ($file + '.bak')
  if (-not (Test-Path $bak)) {
    Copy-Item -LiteralPath $src -Destination $bak
    Write-Output "Backup created: $bak"
  }
}

function Load-BitmapUnlocked([string]$path) {
  $img = [System.Drawing.Image]::FromFile($path)
  $bmp = New-Object System.Drawing.Bitmap($img)
  $img.Dispose()
  return $bmp
}

function Save-BitmapToPath([System.Drawing.Bitmap]$bmp, [string]$destPath) {
  $tmpPath = "$destPath.tmp.png"
  if (Test-Path $tmpPath) { Remove-Item -LiteralPath $tmpPath -Force }
  $bmp.Save($tmpPath, [System.Drawing.Imaging.ImageFormat]::Png)
  Copy-Item -LiteralPath $tmpPath -Destination $destPath -Force
  Remove-Item -LiteralPath $tmpPath -Force
}

# First image: remove palette/hex strip while keeping square canvas
Backup-IfMissing 'add task.png'
$addPath = Join-Path $root 'add task.png'
$addBmp = Load-BitmapUnlocked $addPath
for ($y = 760; $y -lt $addBmp.Height; $y++) {
  for ($x = 0; $x -lt $addBmp.Width; $x++) {
    $addBmp.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, 0, 0, 0))
  }
}
Save-BitmapToPath $addBmp $addPath
$addBmp.Dispose()
Write-Output 'Updated add task.png'

function Crop-To-Square([string]$file, [int]$cropTop, [int]$cropHeight) {
  Backup-IfMissing $file
  $srcPath = Join-Path $root $file
  $src = Load-BitmapUnlocked $srcPath
  $out = New-Object System.Drawing.Bitmap(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($out)
  $g.Clear([System.Drawing.Color]::FromArgb(0, 0, 0, 0))
  $destY = [int]((1024 - $cropHeight) / 2)
  $srcRect = New-Object System.Drawing.Rectangle(0, $cropTop, 1024, $cropHeight)
  $destRect = New-Object System.Drawing.Rectangle(0, $destY, 1024, $cropHeight)
  $g.DrawImage($src, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $src.Dispose()
  Save-BitmapToPath $out $srcPath
  $out.Dispose()
  Write-Output "Updated $file (cropTop=$cropTop cropHeight=$cropHeight)"
}

# Enlarge visible content by normalizing tall canvases
Crop-To-Square 'track goals image.png' 170 976
Crop-To-Square 'reminder.png' 120 976
Crop-To-Square 'task completed.png' 160 976
