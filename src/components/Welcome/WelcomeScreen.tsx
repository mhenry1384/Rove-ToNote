import { Cloud, FilePlus, FileText, FolderOpen } from "lucide-react";
import type { RecentSource } from "../../document/prefs";
import { recentSourceLabel } from "../../menu/appMenu";

interface WelcomeScreenProps {
  onNew: () => void;
  onOpen: () => void;
  onOpenFromDrive: () => void;
  loadError: string | null;
  recentSources: RecentSource[];
  onOpenRecent: (entry: RecentSource) => void;
}

/** File name on the first line, its folder (or "Google Drive") on the second. */
function splitRecentLabel(entry: RecentSource): { name: string; detail: string } {
  if (entry.kind === "drive") return { name: entry.name, detail: "Google Drive" };
  const cut = Math.max(entry.path.lastIndexOf("/"), entry.path.lastIndexOf("\\"));
  return cut < 0
    ? { name: entry.path, detail: "" }
    : { name: entry.path.slice(cut + 1), detail: entry.path.slice(0, cut) };
}

export function WelcomeScreen({
  onNew,
  onOpen,
  onOpenFromDrive,
  loadError,
  recentSources,
  onOpenRecent,
}: WelcomeScreenProps) {
  return (
    <div className="welcome-screen">
      <div className="welcome-screen__card">
        <h1>Rove ToNote</h1>
        <p className="welcome-screen__subtitle">
          Markdown notes and to-do lists, stored in a single file you control.
        </p>
        {loadError && (
          <p className="welcome-screen__error">
            Couldn't reopen your last file: {loadError}
          </p>
        )}
        <div className="welcome-screen__actions">
          <button type="button" className="button button--primary" onClick={onNew}>
            <FilePlus size={16} />
            New Document…
          </button>
          <button type="button" className="button" onClick={onOpen}>
            <FolderOpen size={16} />
            Open Document…
          </button>
          <button type="button" className="button" onClick={onOpenFromDrive}>
            <Cloud size={16} />
            Open from Google Drive…
          </button>
        </div>
        {recentSources.length > 0 && (
          <div className="welcome-screen__recent">
            <h2 className="welcome-screen__recent-title">Recent</h2>
            {recentSources.map((entry) => {
              const label = recentSourceLabel(entry);
              const { name, detail } = splitRecentLabel(entry);
              return (
                <button
                  key={entry.kind === "local" ? entry.path : entry.fileId}
                  type="button"
                  className="welcome-screen__recent-item"
                  title={label}
                  onClick={() => onOpenRecent(entry)}
                >
                  {entry.kind === "local" ? <FileText size={14} /> : <Cloud size={14} />}
                  <span className="welcome-screen__recent-text">
                    <span className="welcome-screen__recent-name">{name}</span>
                    <span className="welcome-screen__recent-detail">{detail}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
