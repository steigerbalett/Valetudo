/*
    Tests of the part of the frontend that does the translating.

    node --test util/i18n/translator_test.mjs
 */
import assert from "node:assert";
import fs from "node:fs";
import {describe, it} from "node:test";
import ts from "typescript";

const source = fs.readFileSync(new URL("../../frontend/src/i18n/Translator.ts", import.meta.url), "utf-8");
const {outputText} = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ES2020, target: ts.ScriptTarget.ES2020}});
const {Translator} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const {translations} = JSON.parse(fs.readFileSync(new URL("../../frontend/public/locales/de.json", import.meta.url), "utf-8"));

describe("Translator", () => {
    const translator = new Translator(translations);
    const icon = {icon: true};
    const link = {link: true};

    it("translates texts and leaves everything else alone", () => {
        assert.strictEqual(translator.translate("Dark mode"), "Dunkel");
        assert.strictEqual(translator.translate(" Dark\n mode "), " Dunkel ");
        assert.strictEqual(translator.translate("Kitchen"), "Kitchen");
        assert.strictEqual(translator.translate("12 %"), "12 %");
        assert.strictEqual(translator.translate(""), "");
    });

    it("translates texts with values", () => {
        assert.strictEqual(translator.translate("Current robot time: 12:00"), "Aktuelle Roboterzeit: 12:00");
        assert.strictEqual(translator.translate("Total Time"), "Zeit gesamt");
        assert.strictEqual(translator.translate("Current language: "), "Aktuelle Sprache:  ");
        assert.strictEqual(translator.translate("1 Pre-Action"), "1 Voraktion(en)");
        assert.strictEqual(translator.translate("2 Pre-Actions"), "2 Voraktion(en)");
        assert.strictEqual(translator.translate("How should the segment '$& $1' be called?"), "Wie soll das Segment „$& $1“ heißen?");
    });

    it("doesn't translate names just because they contain a known word", () => {
        assert.strictEqual(translator.translate("Coffee Dock"), "Coffee Dock");
        assert.strictEqual(translator.translate("Please Save"), "Please Save");
    });

    it("translates combined sentences only if all of them are known", () => {
        assert.strictEqual(
            translator.translate("Trade speed for thoroughness and vice-versa. \"Deep\" only applies when mopping."),
            "Tempo gegen Gründlichkeit abwägen und umgekehrt. \"Gründlich\" gilt nur beim Wischen."
        );
        assert.strictEqual(translator.translate("Trade speed for thoroughness and vice-versa. Foo."), "Trade speed for thoroughness and vice-versa. Foo.");
    });

    it("translates markdown block by block", () => {
        assert.strictEqual(translator.translate("**Note**:\n\nHello World\n\n`foo`\n"), "**Hinweis**:\n\nHallo Welt\n\n`foo`\n");
        assert.strictEqual(translator.translate("\n## Quirks\nHello World"), "\n## Zusatzoptionen\nHallo Welt");
    });

    it("reorders parts", () => {
        assert.deepStrictEqual(translator.translateParts([icon, "Join ", "A", " and ", "B", false]), [icon, "A und B verbinden"]);
        assert.deepStrictEqual(translator.translateParts([icon, " Save", null]), [icon, " Speichern"]);
        assert.deepStrictEqual(translator.translateParts([link, icon]), [link, icon]);
        assert.deepStrictEqual(translator.translateParts([icon, "Kitchen", undefined]), [icon, "Kitchen", undefined]);
        assert.deepStrictEqual(
            translator.translateParts(["Connected", icon, "Kitchen"]),
            ["Verbunden", icon, "Kitchen"]
        );
    });

    it("translates known texts that are part of a value", () => {
        assert.deepStrictEqual(
            translator.translateParts(["Valetudo ran into a problem and reincarnated itself. This should never happen.", icon, icon, "Unknown error"]),
            ["Valetudo ist auf ein Problem gestoßen und hat sich selbst neu gestartet. Das sollte nie passieren.", icon, icon, "Unbekannter Fehler"]
        );
    });

    it("finds all of its own texts", () => {
        Object.entries(translations).filter(([text]) => !/\{\d+\}/.test(text)).forEach(([text, translation]) => {
            assert.strictEqual(translator.translate(text), translation);
        });
    });
});
