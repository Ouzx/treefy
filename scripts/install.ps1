# Installs treefy on Windows, the CLI and the app together: the binary from GitHub Releases, its checksum checked, as treefy.exe
# in %LOCALAPPDATA%\Programs\treefy, on your PATH; and the app, which runs `treefy app`, in the Start menu and on the desktop.
#
#   irm https://treefy.ouzx.me/install.ps1 | iex
#
# TREEFY_VERSION  a version to install, as 0.3.0 (the latest release by default)
# TREEFY_INSTALL  the folder to install into (default: %LOCALAPPDATA%\Programs\treefy)
# TREEFY_BASE_URL where the files are, instead of GitHub's (for tests)

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  $base = if ($env:TREEFY_BASE_URL) { $env:TREEFY_BASE_URL.TrimEnd('/') }
    elseif ($env:TREEFY_VERSION) { "https://github.com/Ouzx/treefy/releases/download/v$($env:TREEFY_VERSION.TrimStart('v'))" }
    else { 'https://github.com/Ouzx/treefy/releases/latest/download' }
  # One build, x64: Windows on ARM runs it as it runs any x64 program
  $name = 'treefy-cli-windows-x64.exe'
  $dir = if ($env:TREEFY_INSTALL) { $env:TREEFY_INSTALL } else { Join-Path $env:LOCALAPPDATA 'Programs\treefy' }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("treefy-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    Write-Host "treefy: downloading $name from $base"
    Invoke-WebRequest "$base/$name" -OutFile (Join-Path $tmp $name) -UseBasicParsing
    Invoke-WebRequest "$base/SHA256SUMS" -OutFile (Join-Path $tmp 'SHA256SUMS') -UseBasicParsing
    $sums = Get-Content (Join-Path $tmp 'SHA256SUMS')
    function Sum-Of($file) {
      foreach ($line in $sums) {
        $part = $line -split '\s+', 2
        if ($part.Count -eq 2 -and ($part[1] -eq $file -or $part[1] -eq "*$file")) { return $part[0].ToLower() }
      }
      return $null
    }
    function Check($file) {
      $want = Sum-Of $file
      if (-not $want) { throw "treefy: SHA256SUMS has no checksum for $file" }
      $have = (Get-FileHash (Join-Path $tmp $file) -Algorithm SHA256).Hash.ToLower()
      if ($want -ne $have) { throw "treefy: checksum mismatch for $file (expected $want, got $have); nothing installed" }
    }
    Check $name
    # The app's icon, when the release has one, checked before anything is installed
    $icon = $null
    if (Sum-Of 'treefy.ico') {
      Invoke-WebRequest "$base/treefy.ico" -OutFile (Join-Path $tmp 'treefy.ico') -UseBasicParsing
      Check 'treefy.ico'
      $icon = Join-Path $dir 'treefy.ico'
    }

    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Copy-Item (Join-Path $tmp $name) (Join-Path $dir 'treefy.exe') -Force
    if ($icon) { Copy-Item (Join-Path $tmp 'treefy.ico') $icon -Force }
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
  $exe = Join-Path $dir 'treefy.exe'
  Write-Host "treefy: installed $exe"

  # On the PATH of every terminal opened from now on
  $path = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (-not (($path -split ';') -contains $dir)) {
    [Environment]::SetEnvironmentVariable('Path', ((@(($path + '').TrimEnd(';'), $dir) | Where-Object { $_ }) -join ';'), 'User')
    Write-Host "treefy: added $dir to your PATH; open a new terminal to run treefy"
  }

  # The app: a shortcut that runs `treefy app` in your home folder, its window minimized, as it is the app's server
  $shell = New-Object -ComObject WScript.Shell
  foreach ($folder in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
    $link = $shell.CreateShortcut((Join-Path $folder 'treefy.lnk'))
    $link.TargetPath = $exe
    $link.Arguments = 'app'
    $link.WorkingDirectory = $env:USERPROFILE
    $link.WindowStyle = 7
    $link.Description = 'Review a change by the flows that explain it'
    if ($icon) { $link.IconLocation = $icon }
    $link.Save()
  }
  Write-Host "treefy: installed the app in your Start menu and on your desktop"
  Write-Host "treefy: the app opens in a window of its own with Edge, Chrome or Brave"
}
