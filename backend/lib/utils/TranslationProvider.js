const fs = require("fs");
const path = require("path");

const Logger = require("../Logger");

const ID_REGEX = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const MAX_FILE_SIZE = 2 * 1024 * 1024;

/**
 * Every <id>.json in one of the directories is offered as a translation of the UI.
 *
 * If there are multiple files for the same language, the texts of the later directories take precedence.
 * With that, it is possible to add new translations or fix parts of existing ones without having to rebuild Valetudo.
 */
class TranslationProvider {
    /**
     * @param {object} options
     * @param {Array<string>} options.directories
     */
    constructor(options) {
        this.directories = options.directories;
    }

    /**
     * @public
     * @return {Array<{id: string, language: string}>}
     */
    getAvailableTranslations() {
        const ids = this.directories.flatMap(directory => {
            try {
                return fs.readdirSync(directory).filter(f => f.endsWith(".json")).map(f => path.basename(f, ".json"));
            } catch (e) {
                // It is perfectly fine for these to not exist
                return [];
            }
        });

        return [...new Set(ids)].sort().map(id => {
            return {id: id, translation: this.getTranslation(id)};
        }).filter(({translation}) => {
            return translation !== null;
        }).map(({id, translation}) => {
            return {id: id, language: translation.language};
        });
    }

    /**
     * @public
     * @param {string} id
     * @return {null|{language: string, translations: Object<string, string>}}
     */
    getTranslation(id) {
        if (!ID_REGEX.test(id)) {
            return null;
        }

        const files = this.directories.map(directory => {
            return TranslationProvider.READ_FILE(path.join(directory, `${id}.json`));
        }).filter(file => {
            return file !== null;
        });

        if (files.length === 0) {
            return null;
        }

        return {
            language: files.map(file => file.language).filter(language => typeof language === "string" && language !== "").pop() ?? id,
            translations: Object.assign({}, ...files.map(file => file.translations))
        };
    }

    /**
     * @private
     * @param {string} location
     * @return {null|{language?: string, translations: Object<string, string>}}
     */
    static READ_FILE(location) {
        try {
            if (!fs.existsSync(location)) {
                return null;
            }
            if (fs.statSync(location).size > MAX_FILE_SIZE) {
                // noinspection ExceptionCaughtLocallyJS
                throw new Error("File is too large");
            }

            // Editors on Windows like to add a BOM
            const content = JSON.parse(fs.readFileSync(location, {encoding: "utf-8"}).replace(/^\uFEFF/, ""));

            if (typeof content?.translations !== "object" || content.translations === null || Array.isArray(content.translations)) {
                // noinspection ExceptionCaughtLocallyJS
                throw new Error("There are no \"translations\"");
            }

            return {
                language: content.language,
                translations: Object.fromEntries(Object.entries(content.translations).filter(([key, value]) => typeof value === "string"))
            };
        } catch (e) {
            Logger.warn(`Ignoring invalid translation "${location}": ${e.message}`);

            return null;
        }
    }
}

module.exports = TranslationProvider;
