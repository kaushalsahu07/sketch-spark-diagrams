import type { Board, Library } from "./library.ts";

// Serialize rapid edits so the revision used by each write is the previous committed revision.
export function boardSession(library: Library, board: Board) {
  let current = board;
  let queue = Promise.resolve();
  const draft = "sketchspark.pending."+board.id;
  return {
    initial:board.data,
    save(data: string) {
      try { sessionStorage.setItem(draft,data); } catch { /* IndexedDB still works. */ }
      const write = queue.then(async () => {
        current = await library.save(current,data);
        try { if (sessionStorage.getItem(draft) === data) sessionStorage.removeItem(draft); } catch { /* optional */ }
      });
      queue = write.catch(() => {});
      return write;
    },
  };
}

export async function recoverDraft(library: Library, board: Board) {
  const key = "sketchspark.pending."+board.id;
  let data: string;
  try { data=sessionStorage.getItem(key); } catch { return; }
  if (!data) return;
  if (data !== board.data) await library.create(board.name+" (recovered)",data);
  sessionStorage.removeItem(key);
}
