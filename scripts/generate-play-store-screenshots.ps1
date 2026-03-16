$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Drawing

$root = 'C:\Users\simon\Desktop\reminder app tasks'
$assetsDir = Join-Path $root 'assets'
$outputDir = Join-Path $root 'docs\store\google-play-screenshots'

if (-not (Test-Path $outputDir)) {
  New-Item -ItemType Directory -Path $outputDir | Out-Null
}

function New-Color([string]$hex, [int]$alpha = 255) {
  $value = $hex.TrimStart('#')
  return [System.Drawing.Color]::FromArgb(
    $alpha,
    [Convert]::ToInt32($value.Substring(0, 2), 16),
    [Convert]::ToInt32($value.Substring(2, 2), 16),
    [Convert]::ToInt32($value.Substring(4, 2), 16)
  )
}

function New-RoundedRectPath([float]$x, [float]$y, [float]$width, [float]$height, [float]$radius) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $diameter = $radius * 2
  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
  $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function Fill-RoundedRect($graphics, $brush, [float]$x, [float]$y, [float]$width, [float]$height, [float]$radius) {
  $path = New-RoundedRectPath $x $y $width $height $radius
  try {
    $graphics.FillPath($brush, $path)
  } finally {
    $path.Dispose()
  }
}

function Draw-RoundedRect($graphics, $pen, [float]$x, [float]$y, [float]$width, [float]$height, [float]$radius) {
  $path = New-RoundedRectPath $x $y $width $height $radius
  try {
    $graphics.DrawPath($pen, $path)
  } finally {
    $path.Dispose()
  }
}

function Split-Lines([System.Drawing.Graphics]$graphics, [string]$text, $font, [int]$maxWidth) {
  $words = $text -split '\s+'
  $lines = New-Object System.Collections.Generic.List[string]
  $current = ''

  foreach ($word in $words) {
    if ([string]::IsNullOrWhiteSpace($word)) {
      continue
    }
    $candidate = if ([string]::IsNullOrEmpty($current)) { $word } else { "$current $word" }
    $size = $graphics.MeasureString($candidate, $font)
    if ($size.Width -le $maxWidth -or [string]::IsNullOrEmpty($current)) {
      $current = $candidate
    } else {
      $lines.Add($current)
      $current = $word
    }
  }

  if (-not [string]::IsNullOrEmpty($current)) {
    $lines.Add($current)
  }

  return ,$lines.ToArray()
}

function Draw-MultiLineText($graphics, [string]$text, $font, $brush, [float]$x, [float]$y, [int]$maxWidth, [float]$lineGap = 1.1) {
  $lines = Split-Lines $graphics $text $font $maxWidth
  $lineHeight = $font.GetHeight($graphics) * $lineGap
  for ($index = 0; $index -lt $lines.Length; $index++) {
    $graphics.DrawString($lines[$index], $font, $brush, $x, $y + ($index * $lineHeight))
  }
  return $y + ($lines.Length * $lineHeight)
}

function Draw-Background($graphics, $palette) {
  $rect = New-Object System.Drawing.Rectangle(0, 0, 1080, 1920)
  $gradient = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    (New-Color $palette.Top),
    (New-Color $palette.Bottom),
    60
  )
  try {
    $graphics.FillRectangle($gradient, $rect)
  } finally {
    $gradient.Dispose()
  }

  $blobBrush1 = New-Object System.Drawing.SolidBrush (New-Color $palette.Blob1 88)
  $blobBrush2 = New-Object System.Drawing.SolidBrush (New-Color $palette.Blob2 72)
  $blobBrush3 = New-Object System.Drawing.SolidBrush (New-Color $palette.Blob3 54)
  try {
    $graphics.FillEllipse($blobBrush1, -80, -40, 520, 520)
    $graphics.FillEllipse($blobBrush2, 700, 120, 420, 420)
    $graphics.FillEllipse($blobBrush3, 120, 1360, 700, 520)
  } finally {
    $blobBrush1.Dispose()
    $blobBrush2.Dispose()
    $blobBrush3.Dispose()
  }
}

function Draw-PhoneFrame($graphics, [string]$imagePath) {
  $deviceX = 220
  $deviceY = 540
  $deviceWidth = 640
  $deviceHeight = 1170
  $screenInset = 20
  $screenWidth = $deviceWidth - ($screenInset * 2)
  $screenHeight = $deviceHeight - ($screenInset * 2)

  $shadowBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(36, 32, 50, 46))
  $frameBrush = New-Object System.Drawing.SolidBrush (New-Color '#FCFDFC')
  $screenBrush = New-Object System.Drawing.SolidBrush (New-Color '#101716')
  $borderPen = New-Object System.Drawing.Pen (New-Color '#D5DEDB'), 3
  try {
    Fill-RoundedRect $graphics $shadowBrush ($deviceX + 18) ($deviceY + 26) $deviceWidth $deviceHeight 72
    Fill-RoundedRect $graphics $frameBrush $deviceX $deviceY $deviceWidth $deviceHeight 72
    Draw-RoundedRect $graphics $borderPen $deviceX $deviceY $deviceWidth $deviceHeight 72
    Fill-RoundedRect $graphics $screenBrush ($deviceX + $screenInset) ($deviceY + $screenInset) $screenWidth $screenHeight 58

    $screenPath = New-RoundedRectPath ($deviceX + $screenInset) ($deviceY + $screenInset) $screenWidth $screenHeight 58
    try {
      $graphics.SetClip($screenPath)
      $image = [System.Drawing.Image]::FromFile($imagePath)
      try {
        $targetRatio = $screenWidth / $screenHeight
        $sourceRatio = $image.Width / $image.Height
        if ($sourceRatio -gt $targetRatio) {
          $drawHeight = $screenHeight
          $drawWidth = [int]([Math]::Round($drawHeight * $sourceRatio))
          $drawX = [int]($deviceX + $screenInset - (($drawWidth - $screenWidth) / 2))
          $drawY = $deviceY + $screenInset
        } else {
          $drawWidth = $screenWidth
          $drawHeight = [int]([Math]::Round($drawWidth / $sourceRatio))
          $drawX = $deviceX + $screenInset
          $drawY = [int]($deviceY + $screenInset - (($drawHeight - $screenHeight) / 2))
        }
        $graphics.DrawImage($image, $drawX, $drawY, $drawWidth, $drawHeight)
      } finally {
        $image.Dispose()
      }
    } finally {
      $graphics.ResetClip()
      $screenPath.Dispose()
    }

    $speakerBrush = New-Object System.Drawing.SolidBrush (New-Color '#121B1A')
    try {
      Fill-RoundedRect $graphics $speakerBrush 438 574 204 24 12
    } finally {
      $speakerBrush.Dispose()
    }
  } finally {
    $shadowBrush.Dispose()
    $frameBrush.Dispose()
    $screenBrush.Dispose()
    $borderPen.Dispose()
  }
}

function Draw-Dots($graphics, [int]$activeIndex) {
  $dotY = 1828
  $dotSize = 14
  $spacing = 30
  $totalWidth = (8 * $dotSize) + (7 * $spacing)
  $startX = [int]((1080 - $totalWidth) / 2)
  $inactiveBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(90, 30, 42, 42))
  $activeBrush = New-Object System.Drawing.SolidBrush (New-Color '#0D8A6A')
  try {
    for ($index = 0; $index -lt 8; $index++) {
      $brush = if ($index -eq ($activeIndex - 1)) { $activeBrush } else { $inactiveBrush }
      $graphics.FillEllipse($brush, $startX + ($index * ($dotSize + $spacing)), $dotY, $dotSize, $dotSize)
    }
  } finally {
    $inactiveBrush.Dispose()
    $activeBrush.Dispose()
  }
}

function Draw-PaywallScreen($graphics) {
  $deviceX = 220
  $deviceY = 540
  $screenX = $deviceX + 20
  $screenY = $deviceY + 20
  $screenWidth = 600
  $screenHeight = 1130
  $surfaceBrush = New-Object System.Drawing.SolidBrush (New-Color '#F5F7F6')
  $accentBrush = New-Object System.Drawing.SolidBrush (New-Color '#0D8A6A')
  $accentSoftBrush = New-Object System.Drawing.SolidBrush (New-Color '#BFE6D7')
  $surfaceCardBrush = New-Object System.Drawing.SolidBrush (New-Color '#FFFFFF')
  $softCardBrush = New-Object System.Drawing.SolidBrush (New-Color '#EEF3F1')
  $textBrush = New-Object System.Drawing.SolidBrush (New-Color '#1E2A2A')
  $subBrush = New-Object System.Drawing.SolidBrush (New-Color '#5C6B68')
  $whiteBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $borderPen = New-Object System.Drawing.Pen (New-Color '#DCE4E2'), 2
  $eyebrowFont = New-Object System.Drawing.Font('Segoe UI', 15, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $titleFont = New-Object System.Drawing.Font('Segoe UI', 36, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $bodyFont = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $chipFont = New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  try {
    Fill-RoundedRect $graphics $surfaceBrush $screenX $screenY $screenWidth $screenHeight 58

    $contentX = $screenX + 38
    $currentY = $screenY + 48
    $graphics.DrawString('PACE PRO', $eyebrowFont, $accentBrush, $contentX, $currentY)
    $currentY += 36
    $currentY = Draw-MultiLineText $graphics 'Finish more of what you planned.' $titleFont $textBrush $contentX $currentY ($screenWidth - 76) 1.02
    $currentY += 8
    $currentY = Draw-MultiLineText $graphics 'Pace Pro helps you decide faster, follow through longer, and see proof that your system is working.' $bodyFont $subBrush $contentX $currentY ($screenWidth - 76) 1.18
    $currentY += 20

    Fill-RoundedRect $graphics $softCardBrush $contentX $currentY ($screenWidth - 76) 170 28
    Draw-RoundedRect $graphics $borderPen $contentX $currentY ($screenWidth - 76) 170 28
    $graphics.DrawString('What changes with Pro', $eyebrowFont, $accentBrush, $contentX + 22, $currentY + 18)
    $graphics.DrawString('Less hesitation. More finished tasks.', $chipFont, $textBrush, $contentX + 22, $currentY + 52)
    $graphics.DrawString('AI next step, reminder bursts, and weekly progress review.', $bodyFont, $subBrush, $contentX + 22, $currentY + 84)
    $chipLabels = @('AI next step', 'Smart reminders', 'Weekly progress')
    $chipX = $contentX + 22
    foreach ($chip in $chipLabels) {
      $chipWidth = [int]([Math]::Ceiling(($graphics.MeasureString($chip, $chipFont).Width) + 34))
      Fill-RoundedRect $graphics $accentSoftBrush $chipX ($currentY + 120) $chipWidth 34 17
      $graphics.DrawString($chip, $chipFont, $accentBrush, $chipX + 15, $currentY + 126)
      $chipX += $chipWidth + 10
    }
    $currentY += 196

    $bullets = @(
      @{ Title = 'Know the next step'; Detail = 'Turn a messy list into one clear action you can do now.' },
      @{ Title = 'Keep momentum'; Detail = 'Reminder sequences and check-ins pull you back sooner.' },
      @{ Title = 'See your progress'; Detail = 'History and weekly summaries make consistency visible.' },
      @{ Title = 'Capture tasks fast'; Detail = 'Voice commands let you add and organize without typing.' }
    )

    foreach ($bullet in $bullets) {
      Fill-RoundedRect $graphics $surfaceCardBrush $contentX $currentY ($screenWidth - 76) 112 24
      Draw-RoundedRect $graphics $borderPen $contentX $currentY ($screenWidth - 76) 112 24
      Fill-RoundedRect $graphics $accentBrush ($contentX + 18) ($currentY + 22) 32 32 16
      $graphics.DrawString('+' , $chipFont, $whiteBrush, $contentX + 26, $currentY + 24)
      $graphics.DrawString($bullet.Title, $chipFont, $textBrush, $contentX + 64, $currentY + 16)
      $graphics.DrawString($bullet.Detail, $bodyFont, $subBrush, $contentX + 64, $currentY + 46)
      $currentY += 126
    }

    Fill-RoundedRect $graphics $softCardBrush $contentX $currentY ($screenWidth - 76) 80 24
    $graphics.DrawString('7-day free trial', $chipFont, $textBrush, $contentX + 22, $currentY + 16)
    $graphics.DrawString('Then $4.99/month. Cancel anytime.', $bodyFont, $subBrush, $contentX + 22, $currentY + 42)
    $currentY += 108

    Fill-RoundedRect $graphics $accentBrush $contentX $currentY ($screenWidth - 76) 64 22
    $graphics.DrawString('Start 7-Day Free Trial', $chipFont, $whiteBrush, $contentX + 128, $currentY + 18)
    $graphics.DrawString('Keep using free', $bodyFont, $subBrush, $contentX + 200, $currentY + 80)
  } finally {
    $surfaceBrush.Dispose()
    $accentBrush.Dispose()
    $accentSoftBrush.Dispose()
    $surfaceCardBrush.Dispose()
    $softCardBrush.Dispose()
    $textBrush.Dispose()
    $subBrush.Dispose()
    $whiteBrush.Dispose()
    $borderPen.Dispose()
    $eyebrowFont.Dispose()
    $titleFont.Dispose()
    $bodyFont.Dispose()
    $chipFont.Dispose()
  }
}

$shots = @(
  @{
    Index = 1
    Source = '1. today screen.png'
    Output = '01-play-store-hero.png'
    Headline = 'Get things done. Finally.'
    Subtext = 'See today clearly, finish what matters, and stop dropping the ball.'
    Palette = @{ Top = '#F7FBF9'; Bottom = '#D9F0E6'; Blob1 = '#8FD3BA'; Blob2 = '#F0DDD6'; Blob3 = '#6BB597' }
  },
  @{
    Index = 2
    Source = '2. ai screen.png'
    Output = '02-play-store-ai-coach.png'
    Headline = 'Your AI coach knows what to do next'
    Subtext = 'Ask Pace when you are stuck and get one concrete next step.'
    Palette = @{ Top = '#F1FBF8'; Bottom = '#D6EFE8'; Blob1 = '#9BD9C3'; Blob2 = '#C9E1F3'; Blob3 = '#71BCA3' }
  },
  @{
    Index = 3
    Source = '3..png'
    Output = '03-play-store-reminders.png'
    Headline = 'Smart reminders that won''t let you forget'
    Subtext = 'Built for follow-through, not one ignored notification.'
    Palette = @{ Top = '#FFF8F4'; Bottom = '#F5E0DA'; Blob1 = '#F0B8AE'; Blob2 = '#BFE6D7'; Blob3 = '#E37E7E' }
  },
  @{
    Index = 4
    Source = '4.png'
    Output = '04-play-store-history.png'
    Headline = 'Track your streaks and progress'
    Subtext = 'See proof that your system is working week after week.'
    Palette = @{ Top = '#F4FBF8'; Bottom = '#DBF0E5'; Blob1 = '#9CD8C2'; Blob2 = '#E7EEE9'; Blob3 = '#6FB89E' }
  },
  @{
    Index = 5
    Source = '5.png'
    Output = '05-play-store-voice.png'
    Headline = 'Add tasks with your voice'
    Subtext = 'Capture ideas the second they show up, hands-free.'
    Palette = @{ Top = '#F2FBF7'; Bottom = '#DCEFE6'; Blob1 = '#A1DCCA'; Blob2 = '#D7EADF'; Blob3 = '#64B192' }
  },
  @{
    Index = 6
    Source = '6.png'
    Output = '06-play-store-setup.png'
    Headline = 'Set up in 30 seconds'
    Subtext = 'Quick task creation keeps the system light enough to actually use.'
    Palette = @{ Top = '#FBFAF5'; Bottom = '#EEE7D8'; Blob1 = '#D8D0B7'; Blob2 = '#BFE6D7'; Blob3 = '#8CC5AE' }
  },
  @{
    Index = 7
    Source = '7.png'
    Output = '07-play-store-customize.png'
    Headline = 'Make it yours - your way, your pace'
    Subtext = 'Show only what helps and keep the app shaped around your routine.'
    Palette = @{ Top = '#F5FAF7'; Bottom = '#E1EFEB'; Blob1 = '#B2DBCD'; Blob2 = '#DFE9E5'; Blob3 = '#78BAA3' }
  }
)

$headlineBrush = New-Object System.Drawing.SolidBrush (New-Color '#17302B')
$subtextBrush = New-Object System.Drawing.SolidBrush (New-Color '#46605B')
$kickerBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(190, 23, 48, 43))
$headlineFont = New-Object System.Drawing.Font('Segoe UI', 82, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$subtextFont = New-Object System.Drawing.Font('Segoe UI', 31, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$kickerFont = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)

try {
  foreach ($shot in $shots) {
    $canvas = New-Object System.Drawing.Bitmap(1080, 1920)
    $graphics = [System.Drawing.Graphics]::FromImage($canvas)
    try {
      $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

      Draw-Background $graphics $shot.Palette
      $graphics.DrawString('PACE', $kickerFont, $kickerBrush, 84, 64)
      $headlineBottom = Draw-MultiLineText $graphics $shot.Headline $headlineFont $headlineBrush 84 112 912 1.02
      Draw-MultiLineText $graphics $shot.Subtext $subtextFont $subtextBrush 88 ($headlineBottom + 12) 850 1.22 | Out-Null
      Draw-PhoneFrame $graphics (Join-Path $assetsDir $shot.Source)
      Draw-Dots $graphics $shot.Index

      $outputPath = Join-Path $outputDir $shot.Output
      $canvas.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
      Write-Output "Generated $outputPath"
    } finally {
      $graphics.Dispose()
      $canvas.Dispose()
    }
  }

  $canvas = New-Object System.Drawing.Bitmap(1080, 1920)
  $graphics = [System.Drawing.Graphics]::FromImage($canvas)
  try {
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit

    $palette = @{ Top = '#F7FBF9'; Bottom = '#DCEFE6'; Blob1 = '#A2DBC8'; Blob2 = '#E7EEE9'; Blob3 = '#6FB89E' }
    Draw-Background $graphics $palette
    $graphics.DrawString('PACE', $kickerFont, $kickerBrush, 84, 64)
    $headlineBottom = Draw-MultiLineText $graphics 'Free forever. Pro when you are ready.' $headlineFont $headlineBrush 84 112 912 1.02
    Draw-MultiLineText $graphics 'Start free, then unlock AI, smarter reminders, and deeper progress tools later.' $subtextFont $subtextBrush 88 ($headlineBottom + 12) 860 1.22 | Out-Null
    Draw-PhoneFrame $graphics (Join-Path $assetsDir '1. today screen.png')
    Draw-PaywallScreen $graphics
    Draw-Dots $graphics 8

    $outputPath = Join-Path $outputDir '08-play-store-pro.png'
    $canvas.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Output "Generated $outputPath"
  } finally {
    $graphics.Dispose()
    $canvas.Dispose()
  }
} finally {
  $headlineBrush.Dispose()
  $subtextBrush.Dispose()
  $kickerBrush.Dispose()
  $headlineFont.Dispose()
  $subtextFont.Dispose()
  $kickerFont.Dispose()
}
