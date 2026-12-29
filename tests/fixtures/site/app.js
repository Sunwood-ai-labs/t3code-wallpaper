(() => {
  const popup = document.querySelector('[data-mobile="true"][data-sidebar="sidebar"]');
  const list = popup.querySelector("[data-thread-list]");
  list.append(...document.querySelector("aside [data-thread-list]").cloneNode(true).children);
  const setOpen = (open) => {
    popup.toggleAttribute("data-open", open);
    popup.setAttribute("aria-hidden", String(!open));
  };
  setOpen(false);
  for (const trigger of document.querySelectorAll('[data-slot="sidebar-trigger"]')) trigger.addEventListener("click", () => setOpen(!popup.hasAttribute("data-open")));
  for (const close of document.querySelectorAll("[data-sheet-close], [data-slot='sheet-backdrop']")) close.addEventListener("click", () => setOpen(false));
  for (const toggle of document.querySelectorAll("[data-theme-toggle]")) {
    toggle.addEventListener("click", () => document.documentElement.classList.toggle("dark"));
  }
  window.fixture = { setOpen };
})();
