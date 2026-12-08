const filters = new Set(["all", "arcade", "pinn"]);

function namedFilter(value) {
  let name = String(value || "").replace(/^#/, "").trim().toLowerCase();
  if (name === "piniple") name = "pinn";
  return filters.has(name) ? name : "";
}

function currentFilter() {
  const fromHash = namedFilter(location.hash);
  if (fromHash) return fromHash;
  const params = new URLSearchParams(location.search);
  return namedFilter(params.get("filter") || params.get("tab")) || "all";
}

function applyFilter(name) {
  const shelf = name === "pinn" ? "piniple" : name;
  for (const item of document.querySelectorAll(".grid > li")) {
    item.hidden = name !== "all" && item.dataset.shelf !== shelf;
  }
  for (const tab of document.querySelectorAll(".tabs .tab")) {
    const on = tab.dataset.filter === name;
    tab.classList.toggle("on", on);
    if (on) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
}

function sync() {
  applyFilter(currentFilter());
}

window.addEventListener("hashchange", sync);
window.addEventListener("popstate", sync);
sync();
