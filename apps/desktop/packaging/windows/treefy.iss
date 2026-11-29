; The Windows installer, per user (Inno Setup), as Zed's: the app, the CLI beside it, and the treefy:// scheme,
; whose links Windows hands to the app as its only argument.
[Setup]
AppName=treefy
AppVersion=0.0.0
AppPublisher=treefy
DefaultDirName={localappdata}\Programs\treefy
PrivilegesRequired=lowest
OutputBaseFilename=treefy-setup
ArchitecturesInstallIn64BitMode=x64compatible arm64

[Files]
Source: "treefy-desktop.exe"; DestDir: "{app}"
Source: "treefy-cli.exe"; DestDir: "{app}"

[Icons]
Name: "{userprograms}\treefy"; Filename: "{app}\treefy-desktop.exe"

[Registry]
; treefy://review?repo=<abs path>&entry=<id> opens that review
Root: HKCU; Subkey: "Software\Classes\treefy"; ValueType: string; ValueName: ""; ValueData: "URL:treefy review link"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\treefy"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\treefy\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\treefy-desktop.exe"" ""%1"""
