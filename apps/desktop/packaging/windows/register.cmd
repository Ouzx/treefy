@echo off
rem register.cmd: treefy:// links open treefy-desktop.exe beside this file, for you alone (HKCU, no admin).
rem Run it once from the unzipped folder; run it again after moving the folder.
setlocal
set "app=%~dp0treefy-desktop.exe"
if not exist "%app%" (echo treefy: no treefy-desktop.exe beside %~f0 & exit /b 1)
reg add "HKCU\Software\Classes\treefy" /ve /d "URL:treefy review link" /f >nul || exit /b 1
reg add "HKCU\Software\Classes\treefy" /v "URL Protocol" /d "" /f >nul || exit /b 1
reg add "HKCU\Software\Classes\treefy\shell\open\command" /ve /d "\"%app%\" \"%%1\"" /f >nul || exit /b 1
echo treefy: treefy:// links now open %app%
