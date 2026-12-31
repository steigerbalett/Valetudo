export interface Translation {
    language: string;
    translations: Record<string, string>;
}

interface Pattern {
    regex: RegExp;
    placeholders: number[];
    longestLiteral: string;
    translation: string;
}

// Things that aren't text (such as icons or links) are represented by a character of the unicode private use area
const PRIVATE_USE_AREA_START = 0xE000;
const PRIVATE_USE_AREA_SIZE = 6400;
const NOT_TEXT = "\uE000-\uF8FF";
const PLACEHOLDER = /\{(\d+)\}/;
const MAX_CACHE_SIZE = 2000;

const normalize = (text: string): string => {
    return text.replace(/\s+/g, " ").trim();
};

const escapeRegex = (text: string): string => {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

/**
 * Finds the translation for texts based on the english text.
 *
 * Doing it that way means that there is no need to touch every component to make it translatable. Texts without
 * a translation - such as new ones - are simply displayed in english.
 */
export class Translator {
    private readonly translations: Map<string, string>;
    private readonly patterns: Pattern[];
    private readonly cache = new Map<string, string | undefined>();

    constructor(translations: Record<string, string>) {
        const usable = Object.entries(translations).filter(([key, value]) => {
            return typeof value === "string" && value !== "";
        });

        this.translations = new Map(usable.map(([key, value]) => {
            return [normalize(key), value];
        }));
        this.patterns = usable.filter(([key]) => {
            return PLACEHOLDER.test(key);
        }).map(([key, value]) => {
            return Translator.buildPattern(normalize(key), value);
        }).filter(pattern => {
            return pattern.longestLiteral !== "";
        }).sort((a, b) => {
            return b.longestLiteral.length - a.longestLiteral.length;
        });
    }

    translate(text: string): string {
        if (!/[a-zA-Z]/.test(text)) {
            return text;
        }

        if (this.cache.has(text)) {
            return this.cache.get(text) ?? text;
        }

        const result = this.translateUncached(text);
        if (this.cache.size >= MAX_CACHE_SIZE) {
            this.cache.clear();
        }
        this.cache.set(text, result);

        return result ?? text;
    }

    // Translates parts that together make up one text. Languages differ in word order, so that might change
    translateParts<T>(parts: T[]): T[] {
        const objects: T[] = [];
        const text = parts.map(part => {
            if (typeof part === "string" || typeof part === "number") {
                return `${part}`;
            } else if (part === null || part === undefined || typeof part === "boolean") {
                return "";
            } else {
                objects.push(part);

                return String.fromCharCode(PRIVATE_USE_AREA_START + objects.length - 1);
            }
        }).join("");

        if (!/[a-zA-Z]/.test(text) || objects.length > PRIVATE_USE_AREA_SIZE) {
            return parts;
        }

        const translated = this.translate(text);
        if (translated === text) {
            return parts.map(part => {
                return typeof part === "string" ? this.translate(part) as unknown as T : part;
            });
        }

        // eslint-disable-next-line regexp/no-obscure-range
        return translated.split(/([\uE000-\uF8FF])/).filter(part => {
            return part !== "";
        }).map(part => {
            return objects[part.charCodeAt(0) - PRIVATE_USE_AREA_START] ?? part as unknown as T;
        });
    }

    private translateUncached(text: string): string | undefined {
        const normalizedText = normalize(text);

        // Longer texts are translated block by block
        if (/\n\s*\n/.test(text) && !this.translations.has(normalizedText)) {
            return text.split(/(\n\s*\n)/).map(block => {
                return this.translate(block);
            }).join("");
        }

        const heading = /^(\s*#{1,6} )([^\n]+)(\n.*)?$/s.exec(text);
        if (heading) {
            return `${heading[1]}${this.translate(heading[2])}${this.translate(heading[3] ?? "")}`;
        }

        const translation = this.translations.get(normalizedText) ?? this.translateSentences(normalizedText) ?? this.findPattern(normalizedText) ?? this.translateList(normalizedText);
        if (translation === undefined) {
            return undefined;
        }

        const leading = /^\s*/.exec(text)?.[0] ?? "";
        const trailing = /\s*$/.exec(text)?.[0] ?? "";

        return `${leading}${translation}${trailing}`;
    }

    // Some texts are built from multiple sentences. A mix of two languages would be worse than just english
    private translateSentences(text: string): string | undefined {
        const sentences = text.replace(/([.!?]) (?=[A-Z"])/g, "$1\n").split("\n");
        if (sentences.length > 1) {
            const translatedSentences = sentences.map(sentence => {
                return this.translations.get(sentence) ?? this.findPattern(sentence);
            });

            if (translatedSentences.every(sentence => sentence !== undefined)) {
                return translatedSentences.join(" ");
            }
        }

        return undefined;
    }

    private translateList(text: string): string | undefined {
        const elements = text.split(", ").map(element => {
            return this.translations.get(element);
        });

        return elements.every(element => element !== undefined) ? elements.join(", ") : undefined;
    }

    private findPattern(text: string): string | undefined {
        for (const pattern of this.patterns) {
            const match = text.includes(pattern.longestLiteral) ? pattern.regex.exec(text) : null;

            if (match) {
                return pattern.translation.replace(new RegExp(PLACEHOLDER, "g"), (placeholder, number) => {
                    const i = pattern.placeholders.indexOf(parseInt(number));

                    return i === -1 ? "" : this.translateValue(match[i + 1] ?? "");
                });
            }
        }

        return undefined;
    }

    // Values can be anything including names provided by the user. Therefore, this doesn't look at the patterns
    private translateValue(value: string): string {
        // eslint-disable-next-line regexp/no-obscure-range
        return value.split(/([\uE000-\uF8FF])/).map(part => {
            const translation = this.translations.get(part.trim());

            if (translation !== undefined) {
                return part.replace(part.trim(), () => translation);
            }

            return part.replace(/"([^"]+)"/g, (match, quoted) => {
                return `"${this.translations.get(quoted) ?? quoted}"`;
            });
        }).join("");
    }

    private static buildPattern(key: string, translation: string): Pattern {
        const segments = key.split(new RegExp(PLACEHOLDER, "g"));
        const literals = segments.filter((_, i) => i % 2 === 0);
        const placeholders = segments.filter((_, i) => i % 2 === 1).map(i => parseInt(i));

        const regex = literals.map((literal, i) => {
            if (i === literals.length - 1) {
                return escapeRegex(literal);
            }

            const isFirst = i === 0 && literal === "";
            const isLast = i === literals.length - 2 && literals[i + 1] === "";
            let value = "(.*?)";

            /*
                If there is no space between the placeholder and the text at the start or end, it can only be
                something like an icon or an optional suffix. Without this, it would match way too much.
             */
            if (isFirst && /^[a-zA-Z]/.test(literals[i + 1])) {
                value = `([${NOT_TEXT}\\s]*)`;
            } else if (isLast && /[a-zA-Z]$/.test(literal)) {
                value = `([${NOT_TEXT}\\s]*|s)`;
            } else if (i < literals.length - 2 && literals[i + 1] === "") {
                value = `([^${NOT_TEXT}]*)`;
            }

            // The value might be empty with the whitespace in front of it having been removed
            return isLast && literal.endsWith(" ") ? `${escapeRegex(literal.trimEnd())}(?: ${value})?` : `${escapeRegex(literal)}${value}`;
        }).join("");

        return {
            regex: new RegExp(`^${regex}$`, "s"),
            placeholders: placeholders,
            longestLiteral: literals.map(literal => literal.trim()).sort((a, b) => b.length - a.length)[0],
            translation: translation,
        };
    }
}

