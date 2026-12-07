import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, X } from "lucide-react";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type ClientRect,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  isNonBlankNote,
  parseTodoMarkdown,
  pruneCompletedItems,
  serializeTodoMarkdown,
  sortItemsForDisplay,
  type Priority,
  type SortMode,
  type TodoDoc,
  type TodoItem,
  type TodoNote,
} from "../../document/todoMarkdown";
import { TodoItemRow } from "./TodoItemRow";
import { useDocumentStore } from "../../document/documentStore";
import { appendItemToTodoNote } from "../../document/moveTodoItem";
import { useTodoDropTargetStore } from "../../stores/useTodoDropTargetStore";
import { useToastStore } from "../../stores/useToastStore";

interface TodoEditorProps {
  noteId: string;
  content: string;
  onChange: (content: string) => void;
}

/** A user deletion that the Undo link can reverse, with enough position info
 * to put the deleted thing back where it was. */
type Deletion =
  | { kind: "items"; entries: { item: TodoItem; index: number }[] }
  | { kind: "note"; itemId: string; note: TodoNote; index: number };

const MAX_UNDO = 20;

/** Per-list undo history, kept in memory only so it survives switching
 * between lists (which remounts the editor) but not an app restart. */
const undoStacksByNoteId = new Map<string, Deletion[]>();

const UNDO_TITLES: Record<Deletion["kind"], string> = {
  items: "Restore the deleted completed tasks",
  note: "Restore the last deleted note",
};

/** The to-do list in the tree (other than `currentNoteId`) under a viewport
 * point, if any — see NoteTreeItem's data-todo-drop-id. */
function todoDropTargetAt(x: number, y: number, currentNoteId: string): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const row = el.closest<HTMLElement>("[data-todo-drop-id]");
    if (row) {
      const id = row.dataset.todoDropId ?? null;
      return id === currentNoteId ? null : id;
    }
  }
  return null;
}

function isPointInRect(x: number, y: number, rect: DOMRect | ClientRect | undefined): boolean {
  return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

const SORT_MODES: { mode: SortMode; label: string }[] = [
  { mode: "manual", label: "Manual" },
  { mode: "priority", label: "Priority" },
  { mode: "alphabetical", label: "A–Z" },
];

export function TodoEditor({ noteId, content, onChange }: TodoEditorProps) {
  const [doc, setDoc] = useState<TodoDoc>(() => parseTodoMarkdown(content));
  const [draftText, setDraftText] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const addInputRef = useRef<HTMLTextAreaElement>(null);
  const [pendingScrollId, setPendingScrollId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<Deletion[]>(
    () => undoStacksByNoteId.get(noteId) ?? [],
  );

  // The add box grows to fit its text as it wraps (the list above shrinks
  // to make room, so it grows upward), up to the CSS max-height.
  useLayoutEffect(() => {
    const el = addInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [draftText]);

  useEffect(() => {
    undoStacksByNoteId.set(noteId, undoStack);
  }, [noteId, undoStack]);

  useEffect(() => {
    if (!pendingScrollId) return;
    const el = listRef.current?.querySelector(`[data-item-id="${pendingScrollId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      setPendingScrollId(null);
    }
  }, [pendingScrollId, doc.items]);

  // Latest doc, for code that finishes after an await (moving an item to
  // an encrypted list) and so can't trust the `doc` it closed over.
  const docRef = useRef(doc);
  docRef.current = doc;

  function updateDoc(next: TodoDoc) {
    docRef.current = next;
    setDoc(next);
    onChange(serializeTodoMarkdown(next));
  }

  function updateItems(items: TodoItem[]) {
    updateDoc({ ...docRef.current, items });
  }

  function mapItem(itemId: string, fn: (item: TodoItem) => TodoItem) {
    updateItems(doc.items.map((item) => (item.id === itemId ? fn(item) : item)));
  }

  function handleToggleChecked(itemId: string) {
    const now = new Date().toISOString();
    const next = doc.items.map((item) =>
      item.id === itemId
        ? { ...item, checked: !item.checked, completedAt: !item.checked ? now : undefined }
        : item,
    );
    updateItems(pruneCompletedItems(next));
  }

  function pushUndo(deletion: Deletion) {
    setUndoStack((stack) => [...stack, deletion].slice(-MAX_UNDO));
  }

  function handleDeleteCompleted() {
    // Indices are ascending, so re-inserting in this order on undo puts
    // every item back in its original slot.
    const entries = doc.items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.checked);
    if (entries.length === 0) return;
    pushUndo({ kind: "items", entries });
    updateItems(doc.items.filter((i) => !i.checked));
  }

  function handleDeleteNote(itemId: string, noteId: string) {
    const item = doc.items.find((i) => i.id === itemId);
    const index = item?.notes.findIndex((n) => n.id === noteId) ?? -1;
    if (!item || index === -1) return;
    // Blank notes aren't worth an undo entry.
    if (isNonBlankNote(item.notes[index])) {
      pushUndo({ kind: "note", itemId, note: item.notes[index], index });
    }
    mapItem(itemId, (i) => ({ ...i, notes: i.notes.filter((n) => n.id !== noteId) }));
  }

  function handleUndo() {
    const deletion = undoStack[undoStack.length - 1];
    if (!deletion) return;
    setUndoStack((stack) => stack.slice(0, -1));
    if (deletion.kind === "items") {
      const items = [...doc.items];
      for (const { item, index } of deletion.entries) {
        items.splice(Math.min(index, items.length), 0, item);
      }
      updateItems(items);
    } else {
      // If the note's item has since been deleted too, there's nowhere to put it back.
      mapItem(deletion.itemId, (i) => {
        const notes = [...i.notes];
        notes.splice(Math.min(deletion.index, notes.length), 0, deletion.note);
        return { ...i, notes };
      });
      setPendingScrollId(deletion.itemId);
    }
  }

  function handleAddItem() {
    const text = draftText.trim();
    if (!text) return;
    const newItem: TodoItem = {
      id: crypto.randomUUID(),
      text,
      checked: false,
      priority: "none",
      notes: [],
    };
    updateItems([...doc.items, newItem]);
    setDraftText("");
    setPendingScrollId(newItem.id);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // Dragging an item out of the list and over a to-do list in the tree
  // moves it there on drop. While the pointer is over such a list, nothing
  // in this list is a drop target, so the rows settle back into place.
  const treeTargetRef = useRef<string | null>(null);
  const collisionDetection: CollisionDetection = (args) => {
    const p = args.pointerCoordinates;
    const target =
      p && !isPointInRect(p.x, p.y, listRef.current?.getBoundingClientRect())
        ? todoDropTargetAt(p.x, p.y, noteId)
        : null;
    // Only noted here: dnd-kit runs this while rendering, so the tree's
    // highlight is updated from handleDragMove instead.
    treeTargetRef.current = target;
    return target ? [] : closestCenter(args);
  };

  // Where the pointer is while it's outside the list, so a copy of the
  // dragged item can follow it there (the row itself is clipped by the
  // list's scroll area).
  const [ghost, setGhost] = useState<{ x: number; y: number; text: string } | null>(null);

  function handleDragMove(event: DragMoveEvent) {
    const start = event.activatorEvent as PointerEvent;
    const x = start.clientX + event.delta.x;
    const y = start.clientY + event.delta.y;
    useTodoDropTargetStore.getState().setTarget(treeTargetRef.current);
    if (isPointInRect(x, y, listRef.current?.getBoundingClientRect())) {
      setGhost(null);
    } else {
      const text = docRef.current.items.find((i) => i.id === event.active.id)?.text ?? "";
      setGhost({ x, y, text });
    }
  }

  function endDrag() {
    treeTargetRef.current = null;
    useTodoDropTargetStore.getState().setTarget(null);
    setGhost(null);
  }

  async function moveItemToList(itemId: string, targetId: string) {
    const item = docRef.current.items.find((i) => i.id === itemId);
    if (!item) return;
    if (!(await appendItemToTodoNote(targetId, item))) return;
    updateItems(docRef.current.items.filter((i) => i.id !== itemId));
    const title = useDocumentStore.getState().doc?.notes.find((n) => n.id === targetId)?.title;
    if (title) useToastStore.getState().show(`Moved to "${title}"`);
  }

  function handleDragEnd(event: DragEndEvent) {
    const treeTarget = treeTargetRef.current;
    endDrag();
    const { active, over } = event;
    if (treeTarget) {
      void moveItemToList(String(active.id), treeTarget);
      return;
    }
    if (!over || active.id === over.id) return;
    const oldIndex = doc.items.findIndex((item) => item.id === active.id);
    const newIndex = doc.items.findIndex((item) => item.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    updateItems(arrayMove(doc.items, oldIndex, newIndex));
  }

  const sortedItems = sortItemsForDisplay(doc.items, doc.sortMode);
  const activeCount = doc.items.length - doc.items.filter((i) => i.checked).length;
  const activeItems = sortedItems.slice(0, activeCount);
  const completedItems = sortedItems.slice(activeCount);
  const dragDisabled = doc.sortMode !== "manual";
  const visibleItems = showCompleted ? [...activeItems, ...completedItems] : activeItems;

  function renderRow(item: TodoItem) {
    return (
      <TodoItemRow
        key={item.id}
        item={item}
        dragDisabled={dragDisabled || item.checked}
        onToggleChecked={() => handleToggleChecked(item.id)}
        onTextChange={(text) => mapItem(item.id, (i) => ({ ...i, text }))}
        onPriorityChange={(priority: Priority) =>
          mapItem(item.id, (i) => ({ ...i, priority }))
        }
        onAddNote={() =>
          mapItem(item.id, (i) => ({
            ...i,
            notes: [...i.notes, { id: crypto.randomUUID(), text: "" }],
          }))
        }
        onNoteTextChange={(noteId, text) =>
          mapItem(item.id, (i) => ({
            ...i,
            notes: i.notes.map((n) => (n.id === noteId ? { ...n, text } : n)),
          }))
        }
        onNoteDelete={(noteId) => handleDeleteNote(item.id, noteId)}
        onDiscardBlankNotes={() =>
          mapItem(item.id, (i) => ({ ...i, notes: i.notes.filter(isNonBlankNote) }))
        }
      />
    );
  }

  return (
    <div className="todo-editor">
      <div className="todo-editor__header">
        {undoStack.length > 0 && (
          <button
            type="button"
            className="todo-editor__undo"
            title={UNDO_TITLES[undoStack[undoStack.length - 1].kind]}
            onClick={handleUndo}
          >
            Undo
          </button>
        )}
        <div className="todo-editor__sort-toggle">
          {SORT_MODES.map(({ mode, label }) => (
            <button
              key={mode}
              type="button"
              className={`todo-editor__sort-option${doc.sortMode === mode ? " todo-editor__sort-option--active" : ""}`}
              onClick={() => updateDoc({ ...doc, sortMode: mode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="todo-editor__list" ref={listRef}>
        {doc.items.length === 0 ? (
          <p className="todo-editor__empty">No tasks yet — add one below.</p>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            onDragCancel={endDrag}
          >
            <SortableContext
              items={visibleItems.map((item) => item.id)}
              strategy={verticalListSortingStrategy}
            >
              {activeItems.map(renderRow)}
              {completedItems.length > 0 && (
                <div className="todo-editor__completed-bar">
                  <button
                    type="button"
                    className="todo-editor__completed-toggle"
                    onClick={() => setShowCompleted((v) => !v)}
                  >
                    {showCompleted ? "Hide" : "Show"} completed ({completedItems.length})
                  </button>
                  <button
                    type="button"
                    className="todo-editor__completed-delete"
                    title="Delete all completed tasks"
                    onClick={handleDeleteCompleted}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
              {showCompleted && completedItems.map(renderRow)}
            </SortableContext>
          </DndContext>
        )}
      </div>
      {ghost &&
        createPortal(
          <div className="todo-editor__drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
            {ghost.text}
          </div>,
          document.body,
        )}
      <div className="todo-editor__add-row">
        <textarea
          ref={addInputRef}
          rows={1}
          className="todo-editor__add-input"
          placeholder="Add a task…"
          value={draftText}
          // A task is a single line (Enter adds it), so pasted line breaks become spaces.
          onChange={(e) => setDraftText(e.target.value.replace(/[\r\n]+/g, " "))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleAddItem();
            } else if (e.key === "Escape") {
              setDraftText("");
            }
          }}
        />
        {draftText && (
          <button
            type="button"
            className="todo-editor__add-cancel"
            title="Clear"
            onClick={() => setDraftText("")}
          >
            <X size={14} />
          </button>
        )}
        <button
          type="button"
          className="todo-editor__add-button"
          title="Add task"
          disabled={!draftText.trim()}
          onClick={handleAddItem}
        >
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}
