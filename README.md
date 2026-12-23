# Block Manufacturing — Native Windows Desktop Application

Offline hollow concrete block manufacturing management system built with **C# WinForms (.NET 10 LTS)**, **Microsoft WebView2**, **SQLite (`Microsoft.Data.Sqlite`)**, **NSIS**, and the **React + Vite + TypeScript** frontend.

No Electron, Tauri, Rust/Cargo, or internet connection is required to build or run this application on Windows. Optional Firebase Cloud Sync integration files are included in the repository but currently paused so the desktop app runs fully offline on local SQLite. Because the workspace starts empty, you enter your own Company Name, TIN, phone, address, and preferences in **Settings** after first launch, and the window title automatically syncs to your company name.

---

## Project Structure

```text
Desktop/
├── src/                        # React + TypeScript frontend (UI, reports, Ethiopian calendar, print layouts)
│   ├── components/             # Dashboard, Operations, Materials, Finance, Settings
│   ├── context/                # DataContext, RoleContext, LanguageContext, normalization
│   └── lib/
│       └── desktopBridge.ts    # WebView2 WebMessage bridge client
├── public/                     # Static icons & offline assets
├── App.Desktop/                # Native C# WinForms (.NET 10) desktop host
│   ├── Database/
│   │   ├── DatabaseSchema.cs   # All 21 core tables + extended tables, kv_store & migrations
│   │   └── SqliteDatabaseService.cs
│   ├── Forms/
│   │   └── MainForm.cs         # WebView2 host window (1366x860 / maximized, virtual host, printing, safe close)
│   ├── Services/
│   │   ├── AppPaths.cs         # %LOCALAPPDATA%\BlockManufacturing paths (zero admin required at runtime)
│   │   ├── AutoStartService.cs # Optional per-user HKCU Windows startup registration
│   │   ├── BackupService.cs    # Online SQLite backup, validation & pre-restore safety snapshots
│   │   └── LegacyMigrationService.cs # Auto-imports legacy Electron/Tauri DBs without deleting originals
│   ├── WebBridge/
│   │   ├── BridgeModels.cs
│   │   └── WebBridgeCommandHandler.cs # Allowlisted command validator (never executes raw SQL from JS)
│   ├── Resources/app.ico
│   ├── App.Desktop.csproj
│   └── Program.cs
├── installer/
│   ├── Desktop-Setup.nsi       # NSIS installer script -> KFB-Setup.exe
│   └── app.ico
├── App.Desktop.sln
├── package.json
└── README.md
```

---

## Windows Prerequisites

Install on your Windows 10 / Windows 11 development machine:

1. **Node.js 20+ (LTS)** — [https://nodejs.org/](https://nodejs.org/)
2. **.NET 10 SDK (LTS)** with Windows Desktop workload (`net10.0-windows`) — [https://dotnet.microsoft.com/download/dotnet/10.0](https://dotnet.microsoft.com/download/dotnet/10.0)
3. **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and most Windows 10 PCs)
4. **NSIS 3.x** (Nullsoft Scriptable Install System) — [https://nsis.sourceforge.io/](https://nsis.sourceforge.io/) *(only needed to build `KFB-Setup.exe`)*

> **Offline WebView2 Deployment:** To include an offline WebView2 installer inside `KFB-Setup.exe` for air-gapped Windows PCs, download Microsoft's *WebView2 Evergreen Standalone Installer (x64)* (`MicrosoftEdgeWebView2RuntimeInstallerX64.exe`) and place it at `installer\WebView2Runtime\MicrosoftEdgeWebView2RuntimeInstallerX64.exe` before compiling `Desktop-Setup.nsi`.

---

## Setup, Build & Run on Windows

Open **PowerShell** or **Command Prompt** in the extracted project folder:

### 1. Install Frontend & NuGet Dependencies

```powershell
npm install
dotnet restore App.Desktop/App.Desktop.csproj
```

### 2. Build Frontend + C# Desktop App

```powershell
npm run desktop:build
```

This runs `vite build` (creating `dist/`) and `dotnet build App.Desktop/App.Desktop.csproj -c Release`, which automatically copies `dist/` into `frontend/` next to `KFB.exe`.

### 3. Run Locally on Windows

```powershell
npm run desktop:run
```

Or run the compiled Release binary directly:

```powershell
.\App.Desktop\bin\Release\net10.0-windows\win-x64\KFB.exe
```

*(Or open `App.Desktop.sln` in Visual Studio 2022/2026 after running `npm run build` and press **F5**.)*

---

## Build the Windows Installer (`KFB-Setup.exe`)

1. Publish the Release desktop build (bundles the React `frontend/` directory):

```powershell
npm run desktop:publish
```

2. Compile the NSIS script:

```powershell
makensis installer\Desktop-Setup.nsi
```

*(Or run both steps together with `npm run installer:build` if `makensis` is on your `PATH`.)*

Output installer: **`installer\KFB-Setup.exe`**

### Installer Details
- **Product Name:** `Block Manufacturing`
- **Version:** `4.25`
- **Install Location:** `C:\Program Files\Block Manufacturing`
- **Shortcuts:** Desktop + Start Menu (`Block Manufacturing` & `Uninstall Block Manufacturing`)
- **Uninstall Safety:** Removes program binaries and shortcuts only; `%LOCALAPPDATA%\BlockManufacturing` (database + backups) is preserved.

---

## Local SQLite Storage, Backups & Legacy Migration

- **Active Database:** `%LOCALAPPDATA%\BlockManufacturing\app.db`
- **Automatic & Manual Backups:** `%LOCALAPPDATA%\BlockManufacturing\backups\`
- **Permissions:** Normal daily use does **not** require Windows Administrator privileges because all database, backup, and WebView2 cache files are stored inside `%LOCALAPPDATA%\BlockManufacturing`.
- **Legacy Electron/Tauri Migration:** On first launch when `app.db` has no records yet, `LegacyMigrationService` scans `%LOCALAPPDATA%` and `%APPDATA%` for legacy desktop `.db` / `.sqlite` databases, saves a backup copy first, and imports existing records without deleting or modifying legacy files.
- **Restore Safety:** `BackupService` validates SQLite magic bytes, runs `PRAGMA integrity_check`, verifies expected tables and schema version, writes backups atomically via temp files, locks the database exclusively during restore/rollback, cleans stale `-wal`/`-shm` sidecars, and saves an automatic `pre_restore_*.db` snapshot before replacing the active database.

---

## Supported JS-to-C# WebBridge Commands

All commands sent through `window.chrome.webview.postMessage` require the `https://app.local/` origin and are validated against an allowlist in `WebBridgeCommandHandler.cs` (arbitrary SQL from JavaScript and unapproved backup/restore file paths are strictly blocked):

- `db_get_info`
- `db_get_all_data`
- `db_save_all_data`
- `db_save_entity`
- `db_delete_entity`
- `db_backup`
- `db_restore`
- `db_open_data_folder`
- `dialog_select_backup_file`
- `dialog_select_backup_save_path`
- `app_confirm_close`
- `app_cancel_close`
- `app_get_autostart`
- `app_set_autostart`

---

## Windows Testing Checklist

After running `npm run desktop:run` on a Windows PC, verify:

1. **Startup & Offline Load:** Main window opens at `1366x860` (or maximized) and loads offline cleanly even with Wi-Fi/Ethernet disconnected.
2. **Empty Initial Setup & Title Sync:** Verify the workspace starts empty, then enter a Company Name in **Settings** and confirm the desktop window title updates accordingly.
3. **SQLite Persistence:** In **Settings**, verify **Local SQLite Engine** displays `SQLite 3 (Microsoft.Data.Sqlite)` and points to `%LOCALAPPDATA%\BlockManufacturing\app.db`. Create a test customer, HCB production run, or sale, close the window, reopen, and confirm data persists.
4. **Backup & Restore:** In **Settings**, test **Backup SQLite (.db)**, confirm the native Windows Save dialog opens and creates a `.db` file, and test **Restore SQLite (.db)** (requires Manager PIN if configured).
5. **Open Data Folder:** Click **Open Data Folder** in Settings and confirm Windows Explorer opens `%LOCALAPPDATA%\BlockManufacturing`.
6. **Printing:** Open a Sale GDN, Proforma Invoice, Official Letter, or Report and click Print (`Ctrl+P`) to verify Windows native print preview renders crisp white A4 output.
7. **Installer & Uninstall:** Run `installer\KFB-Setup.exe`, verify Desktop/Start Menu shortcuts launch `KFB.exe` without Admin elevation, then run the Uninstaller and verify `%LOCALAPPDATA%\BlockManufacturing\app.db` remains intact.
