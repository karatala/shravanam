// The sentinel is remounted after each batch, so short lists can fill a tall viewport.
export function loadMoreOnView(node: HTMLElement, load: () => void) {
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    load();
  }, { rootMargin: "0px 0px 180px" });
  observer.observe(node);
  return { destroy: () => observer.disconnect() };
}
