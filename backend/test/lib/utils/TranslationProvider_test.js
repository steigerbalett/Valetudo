const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { afterEach, beforeEach, describe, it } = require("node:test");

const Logger = require("../../../lib/Logger");
const TranslationProvider = require("../../../lib/utils/TranslationProvider");

const LOCALES_PATH = path.join(__dirname, "../../../../frontend/public/locales");

describe("TranslationProvider", () => {
    let root;
    let builtIn;
    let custom;
    let provider;

    beforeEach(() => {
        Logger.setLogLevel("error");

        root = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo_translations_"));
        builtIn = path.join(root, "builtIn");
        custom = path.join(root, "custom");
        fs.mkdirSync(builtIn);
        fs.writeFileSync(path.join(builtIn, "de.json"), JSON.stringify({language: "Deutsch", translations: {Home: "Startseite", Map: "Karte"}}));

        provider = new TranslationProvider({directories: [builtIn, custom]});
    });

    afterEach(() => {
        Logger.setLogLevel("info");
        fs.rmSync(root, {recursive: true});
    });

    it("offers the built-in translations if there is no directory for custom ones", () => {
        assert.deepStrictEqual(provider.getAvailableTranslations(), [{id: "de", language: "Deutsch"}]);
    });

    it("offers files that were added later", () => {
        fs.mkdirSync(custom);
        fs.writeFileSync(path.join(custom, "fr.json"), "\uFEFF" + JSON.stringify({language: "Français", translations: {Home: "Accueil"}}));

        assert.deepStrictEqual(provider.getAvailableTranslations(), [
            {id: "de", language: "Deutsch"},
            {id: "fr", language: "Français"}
        ]);
        assert.deepStrictEqual(provider.getTranslation("fr").translations, {Home: "Accueil"});
    });

    it("allows overriding single texts of a built-in translation", () => {
        fs.mkdirSync(custom);
        fs.writeFileSync(path.join(custom, "de.json"), JSON.stringify({translations: {Home: "Übersicht"}}));

        assert.deepStrictEqual(provider.getTranslation("de"), {
            language: "Deutsch",
            translations: {Home: "Übersicht", Map: "Karte"}
        });
    });

    it("ignores invalid files", () => {
        fs.mkdirSync(custom);
        fs.writeFileSync(path.join(custom, "fr.json"), "{");
        fs.writeFileSync(path.join(custom, "it.json"), JSON.stringify({Home: "Home"}));
        fs.writeFileSync(path.join(custom, "not a language.json"), JSON.stringify({translations: {}}));

        assert.deepStrictEqual(provider.getAvailableTranslations(), [{id: "de", language: "Deutsch"}]);
    });

    it("doesn't leave its directories", () => {
        fs.writeFileSync(path.join(root, "secret.json"), JSON.stringify({translations: {a: "b"}}));

        assert.strictEqual(provider.getTranslation("../secret"), null);
        assert.strictEqual(provider.getTranslation("de/../../secret"), null);
        assert.strictEqual(provider.getTranslation("es"), null);
    });

    describe("Built-in translations", () => {
        const files = fs.existsSync(LOCALES_PATH) ? fs.readdirSync(LOCALES_PATH).filter(f => f.endsWith(".json")) : [];

        files.forEach(file => {
            it(`${file} is valid`, () => {
                const translation = new TranslationProvider({directories: [LOCALES_PATH]}).getTranslation(path.basename(file, ".json"));

                assert.ok(translation);

                Object.entries(translation.translations).forEach(([text, translated]) => {
                    const placeholders = [...text.matchAll(/\{\d+\}/g)].map(([placeholder]) => placeholder);

                    [...translated.matchAll(/\{\d+\}/g)].forEach(([placeholder]) => {
                        assert.ok(placeholders.includes(placeholder), `"${text}" has no ${placeholder}`);
                    });

                    // Components may pass on already translated texts, which would then get translated again
                    assert.ok(
                        (translation.translations[translated] ?? translated) === translated,
                        `The translation "${translated}" of "${text}" is also the source text of something else`
                    );
                });
            });
        });
    });
});
