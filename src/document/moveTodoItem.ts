import { useDocumentStore } from "./documentStore";
import { useVaultStore } from "../stores/useVaultStore";
import { decryptString, encryptString, parseEnvelope, serializeEnvelope } from "./crypto/vaultCrypto";
import { parseTodoMarkdown, serializeTodoMarkdown, type TodoItem } from "./todoMarkdown";

/** Appends `item` to the end of another to-do list note, decrypting and
 * re-encrypting it if that note is encrypted. Resolves false (changing
 * nothing) if the note is gone, isn't a to-do list, or is encrypted while
 * the vault is locked. */
export async function appendItemToTodoNote(noteId: string, item: TodoItem): Promise<boolean> {
  const note = useDocumentStore.getState().doc?.notes.find((n) => n.id === noteId);
  if (!note || note.type !== "todo") return false;
  if (!note.isEncrypted) {
    const doc = parseTodoMarkdown(note.content);
    useDocumentStore
      .getState()
      .setNoteContent(noteId, serializeTodoMarkdown({ ...doc, items: [...doc.items, item] }));
    return true;
  }
  const key = useVaultStore.getState().key;
  if (!key) return false;
  try {
    const doc = parseTodoMarkdown(await decryptString(key, parseEnvelope(note.content)));
    const plaintext = serializeTodoMarkdown({ ...doc, items: [...doc.items, item] });
    const envelope = await encryptString(key, plaintext);
    useDocumentStore.getState().setNoteContent(noteId, serializeEnvelope(envelope));
    return true;
  } catch {
    return false;
  }
}
