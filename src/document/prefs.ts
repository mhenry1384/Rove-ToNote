import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { DocumentSource } from "./documentSource";

/** A recently opened document. Drive entries drop `revisionId`, which goes
 * stale; it's fetched fresh when the file is reopened. */
export type RecentSource =
  | { kind: "local"; path: string }
  | { kind: "drive"; fileId: string; name: string };

/**
 * Small local-only app state, kept separate from the portable `.tonote`
 * document so it doesn't sync/conflict across machines and doesn't pollute
 * the shared file with pure view state.
 */
export interface Prefs {
  lastOpenedSource: DocumentSource | null;
  windowBounds?: { width: number; height: number; x: number; y: number };
  /** docKey(source) -> noteId -> expanded */
  treeExpandState: Record<string, Record<string, boolean>>;
  /** Most-recently-used first, capped at MAX_RECENT_BACKGROUND_IMAGE_URLS. */
  recentBackgroundImageUrls: string[];
  /** Most-recently-used first, capped at MAX_RECENT_EMOJIS. */
  recentEmojis: string[];
  /** Words added to the spell-check dictionary, sorted. */
  customDictionaryWords: string[];
  /** Recently opened documents, most recent first, capped at MAX_RECENT_SOURCES. */
  recentSources: RecentSource[];
}

export const MAX_RECENT_BACKGROUND_IMAGE_URLS = 15;
export const MAX_RECENT_EMOJIS = 18;
export const MAX_RECENT_SOURCES = 10;

export function defaultPrefs(): Prefs {
  return {
    lastOpenedSource: null,
    treeExpandState: {},
    recentBackgroundImageUrls: [],
    recentEmojis: [],
    customDictionaryWords: [],
    recentSources: [],
  };
}

let prefsFilePathPromise: Promise<string> | null = null;

async function getPrefsFilePath(): Promise<string> {
  if (!prefsFilePathPromise) {
    prefsFilePathPromise = (async () => {
      const dir = await appDataDir();
      if (!(await exists(dir))) {
        await mkdir(dir, { recursive: true });
      }
      return join(dir, "prefs.json");
    })();
  }
  return prefsFilePathPromise;
}

export async function loadPrefs(): Promise<Prefs> {
  const path = await getPrefsFilePath();
  if (!(await exists(path))) {
    return defaultPrefs();
  }
  try {
    const raw = await readTextFile(path);
    const parsed = JSON.parse(raw) as Partial<Prefs> & { lastOpenedFilePath?: string | null };
    const merged = { ...defaultPrefs(), ...parsed };
    // Migrate the pre-Drive-support shape: a bare local path with no
    // lastOpenedSource yet.
    if (!merged.lastOpenedSource && typeof parsed.lastOpenedFilePath === "string") {
      merged.lastOpenedSource = { kind: "local", path: parsed.lastOpenedFilePath };
    }
    // Prefs from before the recent-files list: seed it with the last file.
    if (!Array.isArray(parsed.recentSources) && merged.lastOpenedSource) {
      merged.recentSources = [toRecentSource(merged.lastOpenedSource)];
    }
    return merged;
  } catch {
    // Corrupt local prefs are not worth failing the app over — start fresh.
    return defaultPrefs();
  }
}

export async function savePrefs(prefs: Prefs): Promise<void> {
  const path = await getPrefsFilePath();
  await writeTextFile(path, JSON.stringify(prefs, null, 2));
}

export function isNoteExpanded(
  prefs: Prefs,
  docKey: string,
  noteId: string,
): boolean {
  return prefs.treeExpandState[docKey]?.[noteId] ?? true;
}

export function withNoteExpanded(
  prefs: Prefs,
  docKey: string,
  noteId: string,
  expanded: boolean,
): Prefs {
  return {
    ...prefs,
    treeExpandState: {
      ...prefs.treeExpandState,
      [docKey]: {
        ...prefs.treeExpandState[docKey],
        [noteId]: expanded,
      },
    },
  };
}

/** Moves `url` to the front of the recent-background-image list (adding it
 * if new), deduped, capped at MAX_RECENT_BACKGROUND_IMAGE_URLS. */
export function withRecentBackgroundImageUrl(prefs: Prefs, url: string): Prefs {
  const deduped = prefs.recentBackgroundImageUrls.filter((u) => u !== url);
  return {
    ...prefs,
    recentBackgroundImageUrls: [url, ...deduped].slice(0, MAX_RECENT_BACKGROUND_IMAGE_URLS),
  };
}

export function withoutRecentBackgroundImageUrl(prefs: Prefs, url: string): Prefs {
  return {
    ...prefs,
    recentBackgroundImageUrls: prefs.recentBackgroundImageUrls.filter((u) => u !== url),
  };
}

export function withCustomDictionaryWord(prefs: Prefs, word: string): Prefs {
  return {
    ...prefs,
    customDictionaryWords: [...new Set([...prefs.customDictionaryWords, word])].sort(),
  };
}

/** Moves `emoji` to the front of the recent-emoji list (adding it if new),
 * deduped, capped at MAX_RECENT_EMOJIS. */
export function withRecentEmoji(prefs: Prefs, emoji: string): Prefs {
  const deduped = prefs.recentEmojis.filter((e) => e !== emoji);
  return {
    ...prefs,
    recentEmojis: [emoji, ...deduped].slice(0, MAX_RECENT_EMOJIS),
  };
}

export function toRecentSource(source: DocumentSource): RecentSource {
  return source.kind === "local"
    ? { kind: "local", path: source.path }
    : { kind: "drive", fileId: source.fileId, name: source.name };
}

/** Identity of a recent entry. Local paths compare case-insensitively and
 * ignore slash direction, so the same file picked two ways isn't listed twice. */
export function recentSourceKey(source: RecentSource | DocumentSource): string {
  return source.kind === "local"
    ? `local:${source.path.replace(/\\/g, "/").toLowerCase()}`
    : `gdrive:${source.fileId}`;
}

/** Moves `source` to the front of the recent-documents list (adding it if
 * new), deduped, capped at MAX_RECENT_SOURCES. */
export function withRecentSource(prefs: Prefs, source: DocumentSource): Prefs {
  const entry = toRecentSource(source);
  const key = recentSourceKey(entry);
  const rest = prefs.recentSources.filter((r) => recentSourceKey(r) !== key);
  return { ...prefs, recentSources: [entry, ...rest].slice(0, MAX_RECENT_SOURCES) };
}

export function withoutRecentSources(prefs: Prefs, keys: Set<string>): Prefs {
  return {
    ...prefs,
    recentSources: prefs.recentSources.filter((r) => !keys.has(recentSourceKey(r))),
  };
}
