import {Translation, Translator} from "./Translator";

export interface AvailableTranslation {
    id: string;
    language: string;
}

const BASE_URL = "./api/v2/valetudo/translations";
const LOCAL_STORAGE_KEY = "language";
const TIMEOUT = 5000;
export const DEFAULT_LANGUAGE = "en";

let translator: Translator | undefined;
let currentLanguage = DEFAULT_LANGUAGE;

const fetchJSON = async <T>(url: string): Promise<T> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT);

    try {
        const response = await fetch(url, {signal: controller.signal});
        if (!response.ok) {
            throw new Error(`Received status ${response.status}`);
        }

        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
};

const getStoredLanguage = (): string | null => {
    try {
        return window.localStorage.getItem(LOCAL_STORAGE_KEY);
    } catch (e) {
        return null;
    }
};

const findBrowserLanguage = async (): Promise<string> => {
    const wantedLanguages = navigator.languages ?? [navigator.language];
    if (wantedLanguages[0]?.toLowerCase().split("-")[0] === DEFAULT_LANGUAGE) {
        return DEFAULT_LANGUAGE;
    }

    const available = [DEFAULT_LANGUAGE, ...(await fetchAvailableTranslations()).map(({id}) => id)];
    for (const wantedLanguage of wantedLanguages) {
        const match = [wantedLanguage, wantedLanguage.split("-")[0]].map(language => {
            return available.find(id => id.toLowerCase() === language.toLowerCase());
        }).find(id => id !== undefined);

        if (match !== undefined) {
            return match;
        }
    }

    return DEFAULT_LANGUAGE;
};

export const fetchAvailableTranslations = async (): Promise<AvailableTranslation[]> => {
    return fetchJSON<AvailableTranslation[]>(BASE_URL);
};

/**
 * This needs to be done before loading any component, as some texts are created on import
 */
export const loadTranslation = async (): Promise<void> => {
    try {
        const language = getStoredLanguage() ?? await findBrowserLanguage();

        if (language !== DEFAULT_LANGUAGE) {
            const translation = await fetchJSON<Translation>(`${BASE_URL}/${encodeURIComponent(language)}`);

            translator = new Translator(translation.translations);
            currentLanguage = language;
            document.documentElement.lang = language;
        }
    } catch (e) {
        // eslint-disable-next-line no-console
        console.warn("Unable to load translation. Falling back to english.", e);
    }
};

export const getLanguage = (): string => {
    return currentLanguage;
};

export const setLanguage = (language: string): void => {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, language);
    window.location.reload();
};

export const translate = (text: string): string => {
    return translator?.translate(text) ?? text;
};

export const getTranslator = (): Translator | undefined => {
    return translator;
};
