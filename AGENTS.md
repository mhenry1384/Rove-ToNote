# Rove ToNote

Read and follow the shared rules in [../../dotfiles/AGENTS.md](../../dotfiles/AGENTS.md) first (git, release builds, version bumps, installers, debug builds). This file only has what is specific to this project.

## Release builds

- Version scheme: single integer (`vN`, stored as `N.0.0`). Version files include the `tonote` entry in `src-tauri/Cargo.lock`.
- On Windows: after a release build, quit any running Rove ToNote and launch the new build, even if it wasn't running before.
- On macOS: after a release build, relaunch Rove ToNote only if it was already running.
