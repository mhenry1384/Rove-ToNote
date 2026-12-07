import { create } from "zustand";

/** The to-do list in the tree that a to-do item being dragged out of the
 * open list would move to if dropped now (see TodoEditor), so NoteTreeItem
 * can highlight that row. */
interface TodoDropTargetState {
  targetId: string | null;
  setTarget: (targetId: string | null) => void;
}

export const useTodoDropTargetStore = create<TodoDropTargetState>((set) => ({
  targetId: null,
  setTarget: (targetId) => set((s) => (s.targetId === targetId ? s : { targetId })),
}));
