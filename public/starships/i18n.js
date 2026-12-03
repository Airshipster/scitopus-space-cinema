"use strict";

(() => {
    let language = "ru";
    try {
        if (localStorage.getItem("starship-atlas-language") === "en") language = "en";
    } catch {}
    const linkedLanguage = new URLSearchParams(location.hash.slice(1)).get("lang");
    if ([ "ru", "en" ].includes(linkedLanguage)) language = linkedLanguage;
    let catalog = {}, overrides = {};
    const originals = new WeakMap;
    window.atlasLanguage = () => language;
    window.atlasT = (ru, en) => language === "en" ? en : ru;
    window.atlasText = value => {
        if (value === null || value === undefined) return "";
        const text = String(value);
        return language === "en" ? overrides[text] || catalog[text] || text : text;
    };
    function changeAttribute(node, key, attribute) {
        let saved = originals.get(node);
        if (!saved) originals.set(node, saved = {});
        if (!(attribute in saved)) saved[attribute] = node.getAttribute(attribute);
        node.setAttribute(attribute, language === "en" ? node.dataset[key] : saved[attribute]);
    }
    function apply() {
        document.documentElement.lang = language;
        document.title = language === "en" ? "Starship Atlas · SciTopus" : "Атлас космических кораблей · SciTopus";
        document.querySelectorAll("[data-en]").forEach(node => {
            let saved = originals.get(node);
            if (!saved) originals.set(node, saved = {});
            if (!("text" in saved)) saved.text = node.textContent;
            node.textContent = language === "en" ? node.dataset.en : saved.text;
        });
        document.querySelectorAll("[data-en-placeholder]").forEach(node => changeAttribute(node, "enPlaceholder", "placeholder"));
        document.querySelectorAll("[data-en-aria-label]").forEach(node => changeAttribute(node, "enAriaLabel", "aria-label"));
        for (const [id, code] of [ [ "languageRu", "ru" ], [ "languageEn", "en" ] ]) document.getElementById(id).setAttribute("aria-pressed", String(language === code));
    }
    function setLanguage(value) {
        if (![ "ru", "en" ].includes(value)) return;
        language = value;
        try {
            localStorage.setItem("starship-atlas-language", value);
        } catch {}
        apply();
        window.dispatchEvent(new Event("atlas-language-change"));
    }
    window.setAtlasLanguage = setLanguage;
    document.getElementById("languageRu").addEventListener("click", () => setLanguage("ru"));
    document.getElementById("languageEn").addEventListener("click", () => setLanguage("en"));
    apply();
    Promise.all([ fetch("data/en-catalog.json", {
        cache: "no-store"
    }).then(r => r.ok ? r.json() : {}).catch(() => ({})), fetch("data/en-overrides.json", {
        cache: "no-store"
    }).then(r => r.ok ? r.json() : {}).catch(() => ({})) ]).then(([translated, corrected]) => {
        catalog = translated;
        overrides = corrected;
        if (language === "en") window.dispatchEvent(new Event("atlas-language-change"));
    });
})();