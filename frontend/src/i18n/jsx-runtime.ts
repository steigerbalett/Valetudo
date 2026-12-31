/*
    Webpack replaces the jsx runtime of react with this one for everything in src (see webpack.config.js).
    That way, all texts get translated right before they are displayed without having to touch every component.

    To prevent something from being translated, use translate="no" on the element that directly contains the text.
 */
// @ts-ignore
import * as runtime from "react/jsx-runtime";
// @ts-ignore
import * as devRuntime from "react/jsx-dev-runtime";
import {getTranslator} from "./index";

const TRANSLATABLE_PROPS = [
    "alt",
    "aria-label",
    "ariaLabel",
    "helperText",
    "label",
    "message",
    "placeholder",
    "primary",
    "secondary",
    "subheader",
    "title",
    "tooltipTitle"
];
const UNTRANSLATABLE_ELEMENTS = ["code", "pre", "script", "style"];

const translateProps = (type: any, props: any, hasStaticChildren: boolean): any => {
    const translator = getTranslator();

    if (translator === undefined || !props || props.translate === "no" || UNTRANSLATABLE_ELEMENTS.includes(type)) {
        return props;
    }

    let translatedProps = props;
    const set = (name: string, value: unknown) => {
        if (value !== props[name]) {
            if (translatedProps === props) {
                translatedProps = {...props};
            }

            translatedProps[name] = value;
        }
    };

    TRANSLATABLE_PROPS.forEach(name => {
        if (typeof props[name] === "string") {
            set(name, translator.translate(props[name]));
        }
    });

    if (typeof props.children === "string") {
        set("children", translator.translate(props.children));
    } else if (hasStaticChildren && Array.isArray(props.children)) {
        set("children", translator.translateParts(props.children));
    }

    return translatedProps;
};

export const Fragment = runtime.Fragment;

export const jsx = (type: any, props: any, key: any) => {
    return runtime.jsx(type, translateProps(type, props, false), key);
};

export const jsxs = (type: any, props: any, key: any) => {
    return runtime.jsxs(type, translateProps(type, props, true), key);
};

export const jsxDEV = (type: any, props: any, key: any, isStaticChildren: boolean, source: any, self: any) => {
    return devRuntime.jsxDEV(type, translateProps(type, props, isStaticChildren), key, isStaticChildren, source, self);
};
