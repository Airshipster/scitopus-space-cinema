"use strict";

(() => {
    const toolbar = document.querySelector(".toolbar");
    const graphSection = document.getElementById("graphSection");
    if (!toolbar || !graphSection) return;
    const mobile = matchMedia("(max-width: 639px)");
    const tr = (ru, en) => window.atlasT ? window.atlasT(ru, en) : ru;
    let dispose = null;
    function mount() {
        document.body.classList.add("mobile-panels");
        const bar = document.createElement("div");
        bar.className = "mobile-panel-bar";
        toolbar.append(bar);
        const backdrop = document.createElement("div");
        backdrop.className = "mobile-panel-backdrop";
        backdrop.hidden = true;
        document.body.append(backdrop);
        const panels = [], moved = [], translations = [];
        let active = null, lastGraphPointer = 0, expanded = null;
        function text(node, ru, en) {
            translations.push([ node, ru, en ]);
            node.textContent = tr(ru, en);
        }
        function relocate(node, target) {
            if (!node || !node.parentNode) return;
            const marker = document.createComment("mobile-panel-position");
            node.before(marker);
            moved.push([ node, marker ]);
            target.append(node);
        }
        function show(panel, restoreFocus = true) {
            active = panel;
            for (const item of panels) {
                item.panel.hidden = item !== panel;
                item.button.setAttribute("aria-expanded", String(item === panel));
            }
            backdrop.hidden = !panel;
            document.body.classList.toggle("mobile-panel-open", !!panel);
            if (panel) {
                show.lastButton = panel.button;
                panel.close.focus();
            } else if (restoreFocus && show.lastButton) show.lastButton.focus();
        }
        function add(ru, en, titleRu, titleEn, graphOnly = false) {
            const button = document.createElement("button");
            button.type = "button";
            text(button, ru, en);
            button.setAttribute("aria-expanded", "false");
            button.setAttribute("aria-haspopup", "dialog");
            if (graphOnly) button.classList.add("mobile-graph-only");
            const panel = document.createElement("section");
            panel.className = "mobile-panel";
            panel.hidden = true;
            panel.setAttribute("role", "dialog");
            panel.setAttribute("aria-modal", "true");
            const head = document.createElement("div");
            head.className = "mobile-panel-head";
            const label = document.createElement("strong");
            text(label, titleRu, titleEn);
            const close = document.createElement("button");
            close.type = "button";
            close.className = "mobile-panel-close";
            close.textContent = "×";
            const content = document.createElement("div");
            content.className = "mobile-panel-content";
            head.append(label, close);
            panel.append(head, content);
            document.body.append(panel);
            bar.append(button);
            const item = {
                button: button,
                panel: panel,
                close: close,
                content: content,
                label: label,
                titleRu: titleRu,
                titleEn: titleEn
            };
            panels.push(item);
            button.addEventListener("click", () => show(item));
            close.addEventListener("click", () => show(null));
            return item;
        }
        const filters = add("Фильтры", "Filters", "Фильтры", "Filters");
        const settings = add("Настройки", "Settings", "Настройки связей", "Relationship settings", true);
        const navigation = add("Навигация", "Navigate", "Навигация", "Navigation", true);
        const info = add("Объект", "Object", "Выбранный объект", "Selected object", true);
        function field(ru, en, node) {
            if (!node) return;
            const wrap = document.createElement("div");
            wrap.className = "mobile-field";
            const label = document.createElement("span");
            text(label, ru, en);
            wrap.append(label);
            filters.content.append(wrap);
            relocate(node, wrap);
        }
        field("Поиск", "Search", toolbar.querySelector(".search"));
        for (const [id, ru, en] of [ [ "universe", "Вселенная", "Universe" ], [ "media", "Тип вселенной", "Media" ], [ "size", "Размер", "Size" ] ]) field(ru, en, document.getElementById(id)?.closest("label"));
        for (const id of [ "sizeRange", "sortControl", "toolbarResetHost" ]) relocate(document.getElementById(id), filters.content);
        const controls = document.querySelector(".graph-controls");
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        text(summary, "Как читать карту", "How to read the map");
        details.append(summary);
        for (const small of controls.querySelectorAll(":scope > small")) relocate(small, details);
        controls.append(details);
        relocate(controls, settings.content);
        relocate(document.querySelector(".graph-navigation"), navigation.content);
        const graphInfo = document.getElementById("graphInfo");
        relocate(graphInfo, info.content);
        info.content.addEventListener("click", event => {
            if (event.target.closest("#graphInfo button") && typeof atlasGraph !== "undefined" && atlasGraph?.infoSelection?.kind === "universe") requestAnimationFrame(() => show(null, false));
        }, true);
        const zoom = document.createElement("div");
        zoom.className = "mobile-map-zoom";
        for (const [label, id, ru, en] of [ [ "−", "graphZoomOut", "Уменьшить", "Zoom out" ], [ "+", "graphZoomIn", "Увеличить", "Zoom in" ], [ "⌂", "graphFit", "Вписать", "Fit all" ] ]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.setAttribute("aria-label", tr(ru, en));
            button.dataset.ruLabel = ru;
            button.dataset.enLabel = en;
            button.addEventListener("click", () => document.getElementById(id).click());
            zoom.append(button);
        }
        graphSection.append(zoom);
        const poster = document.getElementById("posterViewport");
        const fullscreenButtons = [];
        function setExpanded(target) {
            if (expanded) expanded.classList.remove("is-mobile-fullscreen");
            expanded = target;
            if (expanded) expanded.classList.add("is-mobile-fullscreen");
            document.body.classList.toggle("mobile-map-expanded", !!expanded);
            for (const item of fullscreenButtons) {
                const on = item.target === expanded;
                item.button.setAttribute("aria-pressed", String(on));
                item.button.setAttribute("aria-label", on ? tr("Свернуть карту", "Exit expanded map") : tr("Развернуть на весь экран", "Expand map"));
            }
        }
        function fullscreenButton(target, host) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "mobile-map-fullscreen";
            button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5h5v-5"/></svg>';
            button.setAttribute("aria-pressed", "false");
            button.addEventListener("click", () => setExpanded(expanded === target ? null : target));
            host.prepend(button);
            fullscreenButtons.push({
                button: button,
                target: target
            });
        }
        fullscreenButton(graphSection, zoom);
        fullscreenButton(poster, poster);
        const originalReset = document.getElementById("graphReset"), reset = document.createElement("button");
        reset.type = "button";
        reset.className = "mobile-graph-reset";
        reset.hidden = true;
        reset.addEventListener("click", () => {
            originalReset.click();
            if (typeof atlasGraph !== "undefined") atlasGraph?.dismissUniverseSelection();
        });
        graphSection.append(reset);
        const syncReset = () => {
            reset.hidden = originalReset.disabled;
        };
        const resetObserver = new MutationObserver(syncReset);
        resetObserver.observe(originalReset, {
            attributes: true,
            attributeFilter: [ "disabled" ]
        });
        syncReset();
        function updateLanguage() {
            for (const [node, ru, en] of translations) node.textContent = tr(ru, en);
            for (const item of panels) {
                item.panel.setAttribute("aria-label", tr(item.titleRu, item.titleEn));
                item.close.setAttribute("aria-label", tr("Закрыть", "Close"));
            }
            for (const button of zoom.querySelectorAll("[data-ru-label]")) button.setAttribute("aria-label", tr(button.dataset.ruLabel, button.dataset.enLabel));
            reset.textContent = tr("Сбросить", "Reset");
            setExpanded(expanded);
        }
        updateLanguage();
        window.addEventListener("atlas-language-change", updateLanguage);
        backdrop.addEventListener("click", () => show(null));
        const onKey = event => {
            if (!active) {
                if (event.key === "Escape" && expanded) {
                    event.preventDefault();
                    setExpanded(null);
                }
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopImmediatePropagation();
                show(null);
            }
            if (event.key !== "Tab") return;
            const nodes = [ ...active.panel.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),summary,[tabindex]:not([tabindex="-1"])') ].filter(el => el.getClientRects().length);
            if (!nodes.length) return;
            if (event.shiftKey && document.activeElement === nodes[0]) {
                event.preventDefault();
                nodes.at(-1).focus();
            } else if (!event.shiftKey && document.activeElement === nodes.at(-1)) {
                event.preventDefault();
                nodes[0].focus();
            }
        };
        document.addEventListener("keydown", onKey, true);
        const graphCanvas = document.getElementById("graphCanvas");
        const onGraphPointer = () => {
            lastGraphPointer = Date.now();
        };
        graphCanvas.addEventListener("pointerdown", onGraphPointer);
        const infoObserver = new MutationObserver(() => {
            const selection = typeof atlasGraph !== "undefined" ? atlasGraph?.infoSelection : null;
            if (selection && Date.now() - lastGraphPointer < 1500 && !active && document.body.dataset.view === "graph") {
                lastGraphPointer = 0;
                show(info);
            }
        });
        infoObserver.observe(graphInfo, {
            childList: true
        });
        const viewObserver = new MutationObserver(() => {
            if (active && active !== filters && document.body.dataset.view !== "graph") show(null, false);
            if (expanded && (expanded === graphSection && document.body.dataset.view !== "graph" || expanded === poster && document.body.dataset.view !== "poster")) setExpanded(null);
        });
        viewObserver.observe(document.body, {
            attributes: true,
            attributeFilter: [ "data-view" ]
        });
        dispose = () => {
            show(null, false);
            document.removeEventListener("keydown", onKey, true);
            window.removeEventListener("atlas-language-change", updateLanguage);
            graphCanvas.removeEventListener("pointerdown", onGraphPointer);
            infoObserver.disconnect();
            viewObserver.disconnect();
            resetObserver.disconnect();
            setExpanded(null);
            for (const [node, marker] of moved.reverse()) marker.replaceWith(node);
            details.remove();
            for (const item of panels) item.panel.remove();
            backdrop.remove();
            bar.remove();
            zoom.remove();
            reset.remove();
            for (const item of fullscreenButtons) item.button.remove();
            document.body.classList.remove("mobile-panels");
            dispose = null;
        };
    }
    function update() {
        if (mobile.matches && !dispose) mount(); else if (!mobile.matches && dispose) dispose();
    }
    mobile.addEventListener("change", update);
    update();
})();