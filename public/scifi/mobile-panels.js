"use strict";

(() => {
    const button = document.getElementById("mobile-filter");
    const close = document.getElementById("mobile-filter-close");
    const sidebar = document.querySelector(".sidebar");
    if (!button || !close || !sidebar) return;
    sidebar.id = "mobile-filters-panel";
    button.textContent = "Фильтры";
    button.setAttribute("aria-controls", sidebar.id);
    button.setAttribute("aria-haspopup", "dialog");
    const sync = () => {
        const open = document.body.classList.contains("filters-open");
        button.setAttribute("aria-expanded", String(open));
        if (open) {
            sidebar.setAttribute("role", "dialog");
            sidebar.setAttribute("aria-modal", "true");
        } else {
            sidebar.removeAttribute("role");
            sidebar.removeAttribute("aria-modal");
        }
    };
    const hide = () => {
        document.body.classList.remove("filters-open");
        sync();
        button.focus();
    };
    close.addEventListener("click", hide);
    button.addEventListener("click", () => requestAnimationFrame(() => {
        if (document.body.classList.contains("filters-open")) close.focus();
    }));
    new MutationObserver(sync).observe(document.body, {
        attributes: true,
        attributeFilter: [ "class" ]
    });
    document.addEventListener("keydown", event => {
        if (!document.body.classList.contains("filters-open")) return;
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopImmediatePropagation();
            hide();
        } else if (event.key === "Tab") {
            const focusable = [ ...sidebar.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),summary,[tabindex]:not([tabindex="-1"])') ].filter(el => el.getClientRects().length);
            if (!focusable.length) return;
            if (event.shiftKey && document.activeElement === focusable[0]) {
                event.preventDefault();
                focusable.at(-1).focus();
            } else if (!event.shiftKey && document.activeElement === focusable.at(-1)) {
                event.preventDefault();
                focusable[0].focus();
            }
        }
    }, true);
    matchMedia("(max-width: 900px)").addEventListener("change", event => {
        if (!event.matches) {
            document.body.classList.remove("filters-open");
            sync();
        }
    });
    const fullscreen = document.getElementById("scene-fullscreen");
    const setExpanded = expanded => {
        document.body.classList.toggle("scene-expanded", expanded);
        fullscreen.setAttribute("aria-pressed", String(expanded));
        fullscreen.setAttribute("aria-label", expanded ? "Свернуть на обычный экран" : "Развернуть на весь экран");
        fullscreen.title = fullscreen.getAttribute("aria-label");
    };
    fullscreen.addEventListener("click", () => setExpanded(!document.body.classList.contains("scene-expanded")));
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && document.body.classList.contains("scene-expanded") && !document.body.classList.contains("filters-open")) setExpanded(false);
    });
    new MutationObserver(() => {
        if (document.getElementById("space-stage").hidden) setExpanded(false);
    }).observe(document.getElementById("space-stage"), {
        attributes: true,
        attributeFilter: [ "hidden" ]
    });
    matchMedia("(max-width: 600px)").addEventListener("change", event => {
        if (!event.matches) setExpanded(false);
    });
})();