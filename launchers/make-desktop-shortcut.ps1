$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop "Yoon AI Office.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = Join-Path $root "start-office.bat"
$s.WorkingDirectory = $root
$s.WindowStyle = 7
$s.Description = "Yoon's AI Office"
$s.Save()
Write-Host "Shortcut created: $lnk"
