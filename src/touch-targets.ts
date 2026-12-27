// Turns on the invisible 40 px touch zones of the shared small and medium buttons (vendor/shared ui sizes.css) only while the main input is touch. A mouse keeps the exact button boxes.
export function watchTouchTargets(root: HTMLElement, media = window.matchMedia("(pointer: coarse)")): () => void {
  const update = () => { root.toggleAttribute("data-ui-touch-targets", media.matches); };
  update();
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}
