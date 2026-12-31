/*
    Finds everything in the frontend (and what the backend has it display) that can be translated.

    node util/i18n/extract.mjs                   writes a template with all texts to build/translation_template.json
    node util/i18n/extract.mjs --check           lists what is missing or not used anymore in each translation
    node util/i18n/extract.mjs --check de        same, but just for that language

    It can't know what ends up being displayed, so there will be some false positives. Simply don't translate these.
 */
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import {fileURLToPath} from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOCALES = path.join(ROOT, "frontend/public/locales");
const TEXT_PROPERTIES = /^(title|label|text|body|description|desc|message|placeholder|helperText|primary|secondary|alt|name|aria-label|\w*(Label|Text|Title|Header|Description|Message))$/;
const NO_TEXT = /^(https?:|\.?\/|#|\d+ 1em|\d+px|calc\(|[\d.,\s%-]*$)/;

// Displayed as-is or combined by the frontend
const OTHER_TEXTS = [
    "error", "docked", "idle", "returning", "cleaning", "paused", "manual_control", "moving",
    "zone", "segment", "spot", "target", "resumable",
    "dustbin", "watertank", "mop",
    "Main Brush", "Secondary Brush", "Right Brush", "Left Brush", "Main Filter", "Secondary Filter", "Main Mop",
    "Sensor Cleaning", "Wheel Cleaning", "Dock Cleaning", "Dock Detergent", "Dock Bin",
    "Remaining: {0}", "Downloading...", "Installing...", "{0} Hours",
    "daily", "weekly", "normal", "warm"
];

const texts = new Map();

const normalize = (text) => text.replace(/\s+/g, " ").trim();
const add = (rawText, file) => {
    // Longer texts are translated block by block
    (/\n\s*\n/.test(rawText) ? rawText.split(/\n\s*\n/) : [rawText]).flatMap(block => {
        const heading = /^\s*#{1,6} ([^\n]+)(?:\n(.*))?$/s.exec(block);

        return heading ? [heading[1], heading[2] ?? ""] : [block];
    }).map(normalize).forEach(text => {
        if (/[a-zA-Z]{2}/.test(text.replace(/\{\d+}/g, "")) && !NO_TEXT.test(text) && !texts.has(text)) {
            texts.set(text, path.relative(ROOT, file));
        }
    });
};

// Same as what babel does
const cleanJsxText = (text) => {
    const lines = text.split(/\r\n|\n|\r/);

    return lines.map((line, i) => {
        let trimmed = line.replace(/\t/g, " ");
        if (i !== 0) {
            trimmed = trimmed.replace(/^ +/, "");
        }
        if (i !== lines.length - 1) {
            trimmed = trimmed.replace(/ +$/, "");
        }

        return trimmed;
    }).filter(line => line !== "").join(" ");
};
const decodeEntities = (text) => {
    const entities = {ndash: "–", mdash: "—", amp: "&", apos: "'", quot: "\"", nbsp: "\u00a0", lt: "<", gt: ">", rarr: "→", hellip: "…"};

    return text.replace(/&(\w+);/g, (match, name) => entities[name] ?? match);
};
const templateToText = (node, start = 0) => {
    let text = node.head.text;
    node.templateSpans.forEach((span, i) => {
        text += `{${start + i}}${span.literal.text}`;
    });

    return text;
};

// "foo" + "bar", which is used for longer texts
const isConcatenation = (node) => {
    return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
};
const concatenationToText = (node) => {
    const flatten = (n) => isConcatenation(n) ? [...flatten(n.left), ...flatten(n.right)] : [n];
    const parts = flatten(node);

    if (!parts.some(ts.isStringLiteralLike)) {
        return "";
    }

    let i = 0;
    return parts.map(part => ts.isStringLiteralLike(part) ? part.text : `{${i++}}`).join("");
};

const isIgnoredContext = (node) => {
    const parent = node.parent;

    return (
        ts.isImportDeclaration(parent) || ts.isLiteralTypeNode(parent) || ts.isCaseClause(parent) || ts.isExternalModuleReference(parent) ||
        ts.isElementAccessExpression(parent) || ts.isEnumMember(parent) || ts.isBinaryExpression(parent) && parent.operatorToken.getText().startsWith("=") && parent.operatorToken.getText() !== "=" ||
        ts.isPropertyAssignment(parent) && parent.name === node ||
        ts.isNewExpression(parent) && parent.expression.getText() === "Error" ||
        ts.isCallExpression(parent) && /console|localStorage|addEventListener|getContext|querySelector|includes|useLocalStorage/.test(parent.expression.getText())
    );
};

const visitFrontend = (node, file) => {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
        let text = "";
        let i = 0;

        node.children.forEach(child => {
            if (ts.isJsxText(child)) {
                text += decodeEntities(cleanJsxText(child.text));
            } else if (ts.isJsxExpression(child) && !child.expression) {
                /* a comment */
            } else if (ts.isJsxExpression(child) && ts.isStringLiteralLike(child.expression)) {
                text += child.expression.text;
            } else {
                text += `{${i++}}`;
            }
        });
        add(text, file);
    } else if (isConcatenation(node)) {
        const text = concatenationToText(node);

        if (/[A-Za-z]{2,} [\w{]|[A-Z][a-z]+: /.test(text)) {
            add(text, file);
        }

        return;
    } else if (ts.isTemplateExpression(node) && !isIgnoredContext(node)) {
        const text = templateToText(node);

        if (/[a-z] |[A-Z][a-z]+/.test(text) && !/[;=<]|px|var\(/.test(text)) {
            add(text, file);
        }
    } else if (ts.isStringLiteralLike(node) && !isIgnoredContext(node)) {
        const parent = node.parent;
        const name = ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) ? parent.name.getText().replace(/"/g, "") :
            ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent) ? parent.parent.name.getText() : undefined;

        if (name === undefined ? /^[A-Z][a-z]+$|^[^_/]*[a-zA-Z,.] [a-zA-Z].*$/s.test(node.text) : TEXT_PROPERTIES.test(name) || /^[A-Z][a-z]+( |$)/.test(node.text)) {
            add(node.text, file);
        }
    }

    ts.forEachChild(node, child => visitFrontend(child, file));
};

const visitBackend = (node, file) => {
    if (ts.isPropertyAssignment(node) && /^(title|description|desc|message)$/.test(node.name.getText())) {
        if (ts.isStringLiteralLike(node.initializer)) {
            add(node.initializer.text, file);
        } else if (ts.isTemplateExpression(node.initializer)) {
            add(templateToText(node.initializer), file);
        } else if (isConcatenation(node.initializer)) {
            add(concatenationToText(node.initializer), file);
        }
    }
    if (ts.isPropertyAssignment(node) && node.name.getText() === "options" && ts.isArrayLiteralExpression(node.initializer)) {
        node.initializer.elements.filter(ts.isStringLiteralLike).forEach(element => add(element.text, file));
    }

    ts.forEachChild(node, child => visitBackend(child, file));
};

const walk = (directory, visitor) => {
    fs.readdirSync(directory, {recursive: true}).filter(f => /\.(tsx?|js)$/.test(f)).sort().forEach(f => {
        const file = path.join(directory, f);
        visitor(ts.createSourceFile(file, fs.readFileSync(file, "utf-8"), ts.ScriptTarget.Latest, true, f.endsWith("ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX), file);
    });
};

const load = () => {
    walk(path.join(ROOT, "frontend/src"), visitFrontend);
    ["valetudo_events", "robots/dreame", "core/capabilities"].forEach(d => walk(path.join(ROOT, "backend/lib", d), visitBackend));
    walk(path.join(ROOT, "backend/lib/entities/state"), visitBackend);
    OTHER_TEXTS.forEach(text => add(text, path.join(ROOT, "util/i18n/extract.mjs")));

    return texts;
};

const args = process.argv.slice(2);
load();

if (args[0] === "--check") {
    fs.readdirSync(LOCALES).filter(f => f.endsWith(".json") && (!args[1] || f === `${args[1]}.json`)).forEach(f => {
        const {translations} = JSON.parse(fs.readFileSync(path.join(LOCALES, f), "utf-8"));
        const missing = [...texts].filter(([text]) => translations[text] === undefined);

        missing.forEach(([text, file]) => console.log(`${f}: missing  ${JSON.stringify(text)}  (${file})`));
        console.log(`${f}: ${Object.keys(translations).length} translations, ${missing.length} of ${texts.size} texts without one`);
    });
} else {
    fs.mkdirSync(path.join(ROOT, "build"), {recursive: true});
    fs.writeFileSync(path.join(ROOT, "build/translation_template.json"), JSON.stringify({
        language: "Name of the language in that language",
        translations: Object.fromEntries([...texts.keys()].map(text => [text, ""]))
    }, null, 2));
    console.log(`Found ${texts.size} texts`);
}
