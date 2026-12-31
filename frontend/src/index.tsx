import { createRoot } from "react-dom/client";
import {loadTranslation} from "./i18n";

// @ts-ignore
const root = createRoot(document.getElementById("root"));

loadTranslation().then(() => {
    return import(/* webpackMode: "eager" */ "./App");
}).then(({default: App}) => {
    root.render(<App/>);
});
