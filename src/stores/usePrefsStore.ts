import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import {
  defaultPrefs,
  isNoteExpanded,
  loadPrefs,
  savePrefs,
  withCustomDictionaryWord,
  withNoteExpanded,
  withRecentBackgroundImageUrl,
  withRecentEmoji,
  withoutRecentBackgroundImageUrl,
  withoutRecentSources,
  withRecentSource,
  recentSourceKey,
  type Prefs,
  type RecentSource,
} from "../document/prefs";
import type { DocumentSource } from "../document/documentSource";

interface PrefsState {
  prefs: Prefs;
  isLoaded: boolean;
  load: () => Promise<void>;
  /** Also moves the source to the top of the recent-documents list. */
  setLastOpenedSource: (source: DocumentSource | null) => Promise<void>;
  removeRecentSources: (sources: RecentSource[]) => Promise<void>;
  clearRecentSources: () => Promise<void>;
  /** Drops local recent files that no longer exist on disk. Drive entries
   * are kept: checking them needs a network round-trip and a sign-in. */
  pruneMissingRecentSources: () => Promise<void>;
  isExpanded: (docKey: string, noteId: string) => boolean;
  setExpanded: (
    docKey: string,
    noteId: string,
    expanded: boolean,
  ) => Promise<void>;
  addRecentBackgroundImageUrl: (url: string) => Promise<void>;
  removeRecentBackgroundImageUrl: (url: string) => Promise<void>;
  addRecentEmoji: (emoji: string) => Promise<void>;
  addCustomDictionaryWord: (word: string) => Promise<void>;
}

export const usePrefsStore = create<PrefsState>((set, get) => ({
  prefs: defaultPrefs(),
  isLoaded: false,

  load: async () => {
    const prefs = await loadPrefs();
    set({ prefs, isLoaded: true });
  },

  setLastOpenedSource: async (source) => {
    const base = { ...get().prefs, lastOpenedSource: source };
    const next = source ? withRecentSource(base, source) : base;
    set({ prefs: next });
    await savePrefs(next);
  },

  removeRecentSources: async (sources) => {
    if (sources.length === 0) return;
    const next = withoutRecentSources(get().prefs, new Set(sources.map(recentSourceKey)));
    set({ prefs: next });
    await savePrefs(next);
  },

  clearRecentSources: async () => {
    const next = { ...get().prefs, recentSources: [] };
    set({ prefs: next });
    await savePrefs(next);
  },

  pruneMissingRecentSources: async () => {
    const local = get().prefs.recentSources.filter((r) => r.kind === "local");
    if (local.length === 0) return;
    // Checked in Rust: the fs plugin's scope would report a file outside it
    // as missing, which would wrongly drop it from the list.
    const found = await invoke<boolean[]>("paths_exist", { paths: local.map((r) => r.path) });
    await get().removeRecentSources(local.filter((_, i) => found[i] === false));
  },

  isExpanded: (docKey, noteId) => isNoteExpanded(get().prefs, docKey, noteId),

  setExpanded: async (docKey, noteId, expanded) => {
    const next = withNoteExpanded(get().prefs, docKey, noteId, expanded);
    set({ prefs: next });
    await savePrefs(next);
  },

  addRecentBackgroundImageUrl: async (url) => {
    const next = withRecentBackgroundImageUrl(get().prefs, url);
    set({ prefs: next });
    await savePrefs(next);
  },

  removeRecentBackgroundImageUrl: async (url) => {
    const next = withoutRecentBackgroundImageUrl(get().prefs, url);
    set({ prefs: next });
    await savePrefs(next);
  },

  addRecentEmoji: async (emoji) => {
    const next = withRecentEmoji(get().prefs, emoji);
    set({ prefs: next });
    await savePrefs(next);
  },

  addCustomDictionaryWord: async (word) => {
    const next = withCustomDictionaryWord(get().prefs, word);
    set({ prefs: next });
    await savePrefs(next);
  },
}));
