/**
 * App Desktop Bridge Service
 * 
 * Provides communication between the React frontend and C# WinForms host
 * via Microsoft WebView2 WebMessage API.
 * 
 * In desktop mode: communicates with App.Desktop.
 * In browser mode: falls back seamlessly to localStorage and JSON export/import.
 */

export interface DesktopBridgeResponse<T = unknown> {
  id?: string;
  success: boolean;
  data?: T;
  error?: string;
  path?: string;
}

export interface DesktopCommandPayload {
  id: string;
  cmd: string;
  args?: Record<string, unknown>;
}

class DesktopBridge {
  private messageIdCounter = 0;
  private pendingRequests = new Map<string, {
    resolve: (value: DesktopBridgeResponse<any>) => void;
    reject: (reason?: any) => void;
    timeoutId: any;
  }>();
  private initialized = false;

  constructor() {
    this.initListener();
  }

  /**
   * Check if running inside Microsoft WebView2 desktop host
   */
  public isDesktop(): boolean {
    return Boolean(
      typeof window !== "undefined" &&
      (window as any).chrome?.webview &&
      typeof (window as any).chrome.webview.postMessage === "function"
    );
  }

  private initListener() {
    if (typeof window === "undefined" || this.initialized) return;

    if (this.isDesktop()) {
      try {
        (window as any).chrome.webview.addEventListener("message", (event: any) => {
          let payload: DesktopBridgeResponse;
          try {
            payload = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
          } catch {
            payload = event.data;
          }

          if (payload && payload.id && this.pendingRequests.has(payload.id)) {
            const req = this.pendingRequests.get(payload.id)!;
            clearTimeout(req.timeoutId);
            this.pendingRequests.delete(payload.id);
            req.resolve(payload);
          }
        });
        this.initialized = true;
      } catch (e) {
        console.warn("Could not register WebView2 message listener:", e);
      }
    }
  }

  /**
   * Send a validated command to the C# Desktop host
   */
  public async sendCommand<T = any>(
    cmd: string,
    args?: Record<string, unknown>,
    timeoutMs = 15000
  ): Promise<DesktopBridgeResponse<T>> {
    if (!this.isDesktop()) {
      return {
        success: false,
        error: "Not running in App Desktop environment (Browser Mode)",
      };
    }

    const id = `cmd_${Date.now()}_${++this.messageIdCounter}`;
    const payload: DesktopCommandPayload = { id, cmd, args };

    return new Promise<DesktopBridgeResponse<T>>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          resolve({
            id,
            success: false,
            error: `Desktop command '${cmd}' timed out after ${timeoutMs}ms`,
          });
        }
      }, timeoutMs);

      this.pendingRequests.set(id, { resolve, reject, timeoutId });

      try {
        (window as any).chrome.webview.postMessage(payload);
      } catch (err: any) {
        clearTimeout(timeoutId);
        this.pendingRequests.delete(id);
        resolve({
          id,
          success: false,
          error: err?.message || "Failed to post message to WebView2",
        });
      }
    });
  }

  // =========================================================================
  // Standardized Bridge Operations
  // =========================================================================

  /**
   * Get SQLite database file path and status
   */
  public async getDbInfo() {
    return this.sendCommand<any>("db_get_info");
  }

  /**
   * Load all records from all 21 SQLite tables
   */
  public async getAllData() {
    return this.sendCommand<any>("db_get_all_data");
  }

  /**
   * Load a single page of records from an allowlisted SQLite table
   */
  public async getTablePage<T = unknown>(table: string, limit = 100, offset = 0) {
    return this.sendCommand<{
      table: string;
      rows: T[];
      total: number;
      limit: number;
      offset: number;
    }>("db_get_table", { table, limit, offset });
  }

  /**
   * Save all data to SQLite database in a single transaction
   */
  public async saveAllData(data: Record<string, unknown>) {
    return this.sendCommand<any>("db_save_all_data", { data });
  }

  /**
   * Save or update a single record in a specific SQLite table
   */
  public async saveEntity(table: string, entity: Record<string, unknown>) {
    return this.sendCommand<any>("db_save_entity", { table, entity });
  }

  /**
   * Delete a record by ID from a specific SQLite table
   */
  public async deleteEntity(table: string, id: string) {
    return this.sendCommand<any>("db_delete_entity", { table, id });
  }

  /**
   * Backup SQLite database file
   */
  public async backupDatabase(destinationPath?: string) {
    return this.sendCommand<{ path: string }>("db_backup", { destinationPath });
  }

  /**
   * Restore SQLite database from backup file
   */
  public async restoreDatabase(sourcePath?: string) {
    return this.sendCommand<any>("db_restore", { sourcePath });
  }

  /**
   * Open the local application data folder in Windows Explorer
   */
  public async openDataFolder() {
    return this.sendCommand<any>("db_open_data_folder");
  }

  /**
   * Open native Windows file picker dialog to choose a backup file to restore
   */
  public async selectBackupFile() {
    return this.sendCommand<{ path: string }>("dialog_select_backup_file");
  }

  /**
   * Open native Windows save file dialog to choose backup destination
   */
  public async selectBackupSavePath(suggestedName?: string) {
    return this.sendCommand<{ path: string }>("dialog_select_backup_save_path", { suggestedName });
  }

  /**
   * Confirm application close
   */
  public async confirmClose() {
    return this.sendCommand<any>("app_confirm_close");
  }

  /**
   * Cancel application close
   */
  public async cancelClose() {
    return this.sendCommand<any>("app_cancel_close");
  }

  /**
   * Check whether App Desktop is registered to launch automatically when Windows starts
   */
  public async getAutoStart() {
    return this.sendCommand<{ enabled: boolean; executablePath?: string }>("app_get_autostart");
  }

  /**
   * Enable or disable launching App Desktop automatically when Windows starts
   */
  public async setAutoStart(enabled: boolean) {
    return this.sendCommand<{ enabled: boolean; executablePath?: string }>("app_set_autostart", { enabled });
  }
}

export const desktopBridge = new DesktopBridge();
