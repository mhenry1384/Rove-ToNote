import { invoke } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { message, open, save } from "@tauri-apps/plugin-dialog";
import { useDocumentStore } from "../document/documentStore";
import { usePrefsStore } from "../stores/usePrefsStore";
import { useDriveStore } from "../stores/useDriveStore";
import { useSelectionStore } from "../stores/useSelectionStore";
import { useBackupStore } from "../stores/useBackupStore";
import { useAboutStore } from "../stores/useAboutStore";
import { getActiveMarkdownView } from "../components/NoteEditor/activeMarkdownEditor";
import { sortLines } from "../components/NoteEditor/sortLines";
import type { RecentSource } from "../document/prefs";

const FILE_FILTERS = [{ name: "Rove ToNote Document", extensions: ["tonote"] }];

function withExtension(path: string): string {
  return path.toLowerCase().endsWith(".tonote") ? path : `${path}.tonote`;
}

async function flushIfDirty(): Promise<void> {
  const { isDirty, save: saveDoc } = useDocumentStore.getState();
  if (isDirty) await saveDoc();
}

async function reportError(context: string, err: unknown): Promise<void> {
  const detail = err instanceof Error ? err.message : String(err);
  await message(`${context}\n\n${detail}`, { title: "Rove ToNote", kind: "error" });
}

export async function handleNew(): Promise<void> {
  await flushIfDirty();
  const path = await save({
    title: "New Rove ToNote Document",
    filters: FILE_FILTERS,
  });
  if (!path) return;
  const fullPath = withExtension(path);
  try {
    await useDocumentStore.getState().newDocument(fullPath);
    await usePrefsStore.getState().setLastOpenedSource({ kind: "local", path: fullPath });
  } catch (err) {
    await reportError("Couldn't create that file.", err);
  }
}

export async function handleOpen(): Promise<void> {
  await flushIfDirty();
  const picked = await open({
    title: "Open Rove ToNote Document",
    filters: FILE_FILTERS,
    multiple: false,
  });
  if (!picked || Array.isArray(picked)) return;
  try {
    await useDocumentStore.getState().openDocument(picked);
    await usePrefsStore.getState().setLastOpenedSource({ kind: "local", path: picked });
  } catch (err) {
    await reportError("Couldn't open that file.", err);
  }
}

/** Opens a document from the recent-files list. A local file that's gone is
 * dropped from the list instead of being reported as a read error. */
export async function handleOpenRecent(entry: RecentSource): Promise<void> {
  await flushIfDirty();
  if (entry.kind === "local") {
    const [found] = await invoke<boolean[]>("paths_exist", { paths: [entry.path] }).catch(() => [true]);
    if (!found) {
      await usePrefsStore.getState().removeRecentSources([entry]);
      await reportError("That file no longer exists, so it was removed from the recent files list.", entry.path);
      return;
    }
    try {
      await useDocumentStore.getState().openDocument(entry.path);
      await usePrefsStore.getState().setLastOpenedSource({ kind: "local", path: entry.path });
    } catch (err) {
      await reportError("Couldn't open that file.", err);
    }
    return;
  }
  try {
    if (!useDriveStore.getState().isSignedIn) {
      await useDriveStore.getState().signIn();
    }
    await useDocumentStore.getState().openFromDrive(entry.fileId, entry.name);
    const source = useDocumentStore.getState().source;
    if (source?.kind === "drive") {
      await usePrefsStore.getState().setLastOpenedSource(source);
    }
  } catch (err) {
    await reportError("Couldn't open that Google Drive file.", err);
  }
}

export function recentSourceLabel(entry: RecentSource): string {
  return entry.kind === "local" ? entry.path : `${entry.name} (Google Drive)`;
}

export async function handleSave(): Promise<void> {
  try {
    await useDocumentStore.getState().save();
  } catch (err) {
    await reportError("Couldn't save the file.", err);
  }
}

async function handleSaveAs(): Promise<void> {
  const { doc, source } = useDocumentStore.getState();
  if (!doc) return;
  const path = await save({
    title: "Save Rove ToNote Document As",
    filters: FILE_FILTERS,
    defaultPath: source?.kind === "local" ? source.path : undefined,
  });
  if (!path) return;
  const fullPath = withExtension(path);
  try {
    await useDocumentStore.getState().saveAs(fullPath);
    await usePrefsStore.getState().setLastOpenedSource({ kind: "local", path: fullPath });
  } catch (err) {
    await reportError("Couldn't save the file.", err);
  }
}

/** Signs in if needed, then opens the "pick a Drive file" modal — the modal
 * itself (DriveFilePicker) calls openFromDrive + setLastOpenedSource once
 * the user picks a row. */
export async function handleOpenFromDrive(): Promise<void> {
  await flushIfDirty();
  try {
    if (!useDriveStore.getState().isSignedIn) {
      await useDriveStore.getState().signIn();
    }
    await useDriveStore.getState().openPicker();
  } catch (err) {
    await reportError("Couldn't connect to Google Drive.", err);
  }
}

/** Signs in if needed, then opens the "name this copy" modal — the modal
 * itself (SaveToDriveModal) calls saveCopyToDrive + setLastOpenedSource. */
export async function handleSaveCopyToDrive(): Promise<void> {
  const { doc } = useDocumentStore.getState();
  if (!doc) return;
  try {
    if (!useDriveStore.getState().isSignedIn) {
      await useDriveStore.getState().signIn();
    }
    useDriveStore.getState().openSaveCopyPrompt();
  } catch (err) {
    await reportError("Couldn't connect to Google Drive.", err);
  }
}

async function handleDriveSignOut(): Promise<void> {
  await useDriveStore.getState().signOut();
}

async function handleExit(): Promise<void> {
  try {
    await flushIfDirty();
  } catch (err) {
    // A save failure must never prevent Exit from actually exiting.
    console.error("Failed to save before exiting:", err);
  }
  await getCurrentWindow().destroy();
}

function handleUndoDelete(): void {
  const entry = useDocumentStore.getState().deletedStack[0];
  if (!entry) return;
  useDocumentStore.getState().restoreNote(entry.rootId);
  useSelectionStore.getState().select(entry.rootId);
}

/** Sorts the open markdown note's lines alphabetically (see sortLines for
 * which lines). No-op when no markdown note is open. */
function handleSortLines(): void {
  const view = getActiveMarkdownView();
  if (!view) return;
  sortLines(view);
  view.focus();
}

function handleViewBackups(): void {
  useBackupStore.getState().open();
}

function handleAbout(): void {
  useAboutStore.getState().open();
}

let saveMenuItem: MenuItem | null = null;
let driveAuthMenuItem: MenuItem | null = null;
let undoMenuItem: MenuItem | null = null;
let viewBackupsMenuItem: MenuItem | null = null;

/** Keeps the Save menu item's enabled state in sync with the document's dirty flag. */
function watchDirtyState(): void {
  useDocumentStore.subscribe((state, prevState) => {
    if (state.isDirty !== prevState.isDirty && saveMenuItem) {
      void saveMenuItem.setEnabled(state.isDirty);
    }
  });
}

/** Keeps the Undo menu item's enabled state in sync with whether there's a
 * deleted note left to restore. */
function watchDeletedStack(): void {
  useDocumentStore.subscribe((state, prevState) => {
    const hadEntries = prevState.deletedStack.length > 0;
    const hasEntries = state.deletedStack.length > 0;
    if (hadEntries !== hasEntries && undoMenuItem) {
      void undoMenuItem.setEnabled(hasEntries);
    }
  });
}

/** Keeps the "View Backups…" menu item's enabled state in sync with whether a document is open. */
function watchDocumentSource(): void {
  useDocumentStore.subscribe((state, prevState) => {
    if (state.source !== prevState.source && viewBackupsMenuItem) {
      void viewBackupsMenuItem.setEnabled(!!state.source);
    }
  });
}

/** Keeps the Drive sign-in/out menu item's label in sync with auth state. */
function watchDriveAuthState(): void {
  useDriveStore.subscribe((state, prevState) => {
    if (
      (state.isSignedIn !== prevState.isSignedIn || state.accountEmail !== prevState.accountEmail) &&
      driveAuthMenuItem
    ) {
      const label = state.isSignedIn
        ? `Sign Out of Google Drive${state.accountEmail ? ` (${state.accountEmail})` : ""}`
        : "Sign In to Google Drive…";
      void driveAuthMenuItem.setText(label);
    }
  });
}

let recentMenu: Submenu | null = null;
let recentItemCounter = 0;
let recentRebuild: Promise<void> = Promise.resolve();

async function buildRecentItems(): Promise<(MenuItem | PredefinedMenuItem)[]> {
  const recent = usePrefsStore.getState().prefs.recentSources;
  if (recent.length === 0) {
    return [
      await MenuItem.new({
        id: `file-recent-none-${++recentItemCounter}`,
        text: "No Recent Files",
        enabled: false,
      }),
    ];
  }
  // On Windows "&" marks a menu item's shortcut letter and "&&" shows a
  // literal one, as in a folder named "Notes & Lists".
  const isWindows = /Windows/.test(navigator.userAgent);
  const items: (MenuItem | PredefinedMenuItem)[] = [];
  for (const entry of recent) {
    const label = recentSourceLabel(entry);
    items.push(
      await MenuItem.new({
        id: `file-recent-${++recentItemCounter}`,
        text: isWindows ? label.replace(/&/g, "&&") : label,
        action: () => void handleOpenRecent(entry),
      }),
    );
  }
  items.push(await PredefinedMenuItem.new({ item: "Separator" }));
  items.push(
    await MenuItem.new({
      id: `file-recent-clear-${++recentItemCounter}`,
      text: "Clear Recent Files",
      action: () => void usePrefsStore.getState().clearRecentSources(),
    }),
  );
  return items;
}

/** Rebuilds the Open Recent submenu whenever the recent-files list changes.
 * Rebuilds run one at a time so two quick changes can't interleave items. */
function watchRecentSources(): void {
  usePrefsStore.subscribe((state, prevState) => {
    if (state.prefs.recentSources === prevState.prefs.recentSources) return;
    recentRebuild = recentRebuild.then(async () => {
      const menu = recentMenu;
      if (!menu) return;
      try {
        const items = await buildRecentItems();
        for (const old of await menu.items()) {
          await menu.remove(old);
        }
        await menu.append(items);
      } catch (err) {
        console.error("Failed to rebuild the Open Recent menu:", err);
      }
    });
  });
}

let menuInstalled = false;

export async function installAppMenu(): Promise<void> {
  if (menuInstalled) return;
  menuInstalled = true;

  saveMenuItem = await MenuItem.new({
    id: "file-save",
    text: "Save",
    accelerator: "CmdOrCtrl+S",
    enabled: useDocumentStore.getState().isDirty,
    action: () => void handleSave(),
  });

  driveAuthMenuItem = await MenuItem.new({
    id: "drive-auth",
    text: useDriveStore.getState().isSignedIn ? "Sign Out of Google Drive" : "Sign In to Google Drive…",
    action: () => {
      if (useDriveStore.getState().isSignedIn) void handleDriveSignOut();
      else void useDriveStore.getState().signIn();
    },
  });

  viewBackupsMenuItem = await MenuItem.new({
    id: "file-view-backups",
    text: "View Backups…",
    enabled: !!useDocumentStore.getState().source,
    action: () => handleViewBackups(),
  });

  // No keyboard accelerator: Ctrl+Z is already the markdown editor's own
  // text-undo shortcut, and a global accelerator here would intercept it
  // mid-typing, silently switching the selected note out from under the
  // user (see handleUndoDelete's select() call) and misdirecting keystrokes
  // to the wrong note's content. Menu-click only.
  undoMenuItem = await MenuItem.new({
    id: "edit-undo",
    text: "Undo Delete",
    enabled: useDocumentStore.getState().deletedStack.length > 0,
    action: () => handleUndoDelete(),
  });

  recentMenu = await Submenu.new({
    text: "Open Recent",
    items: await buildRecentItems(),
  });

  const isMac = /Mac/.test(navigator.userAgent);

  const fileMenu = await Submenu.new({
    text: "File",
    items: [
      await MenuItem.new({
        id: "file-new",
        text: "New…",
        accelerator: "CmdOrCtrl+N",
        action: () => void handleNew(),
      }),
      await MenuItem.new({
        id: "file-open",
        text: "Open…",
        accelerator: "CmdOrCtrl+O",
        action: () => void handleOpen(),
      }),
      recentMenu,
      saveMenuItem,
      await MenuItem.new({
        id: "file-save-as",
        text: "Save As…",
        accelerator: "CmdOrCtrl+Shift+S",
        action: () => void handleSaveAs(),
      }),
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new({
        id: "file-open-drive",
        text: "Open from Google Drive…",
        action: () => void handleOpenFromDrive(),
      }),
      await MenuItem.new({
        id: "file-save-copy-drive",
        text: "Save a Copy to Google Drive…",
        action: () => void handleSaveCopyToDrive(),
      }),
      driveAuthMenuItem,
      await PredefinedMenuItem.new({ item: "Separator" }),
      viewBackupsMenuItem,
      // On macOS, quitting lives in the app menu instead (see appMenu below).
      ...(isMac
        ? []
        : [
            await PredefinedMenuItem.new({ item: "Separator" }),
            await MenuItem.new({
              id: "file-exit",
              text: "Exit",
              action: () => void handleExit(),
            }),
          ]),
    ],
  });

  // On macOS, the webview's text-editing shortcuts (Cmd+C/V/X/A/Z) only work
  // when the app menu contains the matching predefined items, so add them
  // there. Windows handles these natively without menu items.
  const macEditItems = isMac
    ? [
        await PredefinedMenuItem.new({ item: "Undo" }),
        await PredefinedMenuItem.new({ item: "Redo" }),
        await PredefinedMenuItem.new({ item: "Separator" }),
        await PredefinedMenuItem.new({ item: "Cut" }),
        await PredefinedMenuItem.new({ item: "Copy" }),
        await PredefinedMenuItem.new({ item: "Paste" }),
        await PredefinedMenuItem.new({ item: "SelectAll" }),
        await PredefinedMenuItem.new({ item: "Separator" }),
      ]
    : [];

  const editMenu = await Submenu.new({
    text: "Edit",
    items: [
      ...macEditItems,
      undoMenuItem,
      await PredefinedMenuItem.new({ item: "Separator" }),
      await MenuItem.new({
        id: "edit-sort-lines",
        text: "Sort Lines",
        action: () => handleSortLines(),
      }),
    ],
  });

  const helpMenu = await Submenu.new({
    text: "Help",
    items: [
      await MenuItem.new({
        id: "help-about",
        text: "About Rove ToNote",
        action: handleAbout,
      }),
    ],
  });

  // macOS always titles the first submenu with the app's name, so give it
  // the standard app-menu contents rather than letting File land there.
  // Quit closes the window (rather than using the predefined Quit item) so
  // it goes through App.tsx's onCloseRequested save/backup/conflict logic.
  const appMenu = isMac
    ? await Submenu.new({
        text: "Rove ToNote",
        items: [
          await PredefinedMenuItem.new({ item: { About: null } }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await PredefinedMenuItem.new({ item: "Services" }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await PredefinedMenuItem.new({ item: "Hide" }),
          await PredefinedMenuItem.new({ item: "HideOthers" }),
          await PredefinedMenuItem.new({ item: "ShowAll" }),
          await PredefinedMenuItem.new({ item: "Separator" }),
          await MenuItem.new({
            id: "app-quit",
            text: "Quit Rove ToNote",
            accelerator: "Cmd+Q",
            action: () => void getCurrentWindow().close(),
          }),
        ],
      })
    : null;

  const menu = await Menu.new({
    items: appMenu ? [appMenu, fileMenu, editMenu, helpMenu] : [fileMenu, editMenu, helpMenu],
  });
  await menu.setAsAppMenu();

  watchDirtyState();
  watchDriveAuthState();
  watchDeletedStack();
  watchDocumentSource();
  watchRecentSources();
}
