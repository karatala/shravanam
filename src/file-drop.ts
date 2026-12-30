/** blocked: this host cannot read a dropped file. */
export type FileDropHandlers = { blocked: boolean; ondrag: (active: boolean) => void; onblocked: () => void; ondrop: (data: DataTransfer | null) => void };

/** Follows files that the person drags over the window. The answer stops it. */
export function watchFileDrop(handlers: FileDropHandlers): () => void {
  let dragDepth = 0;
  const acceptsFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
  const enter = (event: DragEvent) => { if (acceptsFiles(event)) { event.preventDefault(); dragDepth++; handlers.ondrag(!handlers.blocked); } };
  const over = (event: DragEvent) => { if (acceptsFiles(event)) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = handlers.blocked ? "none" : "copy"; } };
  const leave = () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) handlers.ondrag(false); };
  const drop = (event: DragEvent) => {
    if (!acceptsFiles(event)) return;
    event.preventDefault();
    handlers.ondrag(false);
    dragDepth = 0;
    if (handlers.blocked) { handlers.onblocked(); return; }
    handlers.ondrop(event.dataTransfer);
  };
  const nativeDrag = (event: Event) => { handlers.ondrag(Boolean((event as CustomEvent<boolean>).detail)); };
  window.addEventListener("dragenter", enter);
  window.addEventListener("dragover", over);
  window.addEventListener("dragleave", leave);
  window.addEventListener("drop", drop);
  window.addEventListener("shravanam-file-drag", nativeDrag);
  return () => {
    window.removeEventListener("dragenter", enter);
    window.removeEventListener("dragover", over);
    window.removeEventListener("dragleave", leave);
    window.removeEventListener("drop", drop);
    window.removeEventListener("shravanam-file-drag", nativeDrag);
  };
}
