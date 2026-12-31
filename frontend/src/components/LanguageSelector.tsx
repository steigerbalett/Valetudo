import {ListItem, ListItemIcon, ListItemText, MenuItem, Select} from "@mui/material";
import {Translate as LanguageIcon} from "@mui/icons-material";
import React from "react";
import {AvailableTranslation, DEFAULT_LANGUAGE, fetchAvailableTranslations, getLanguage, setLanguage, translate} from "../i18n";

const LanguageSelector: React.FunctionComponent = (): React.ReactElement | null => {
    const [translations, setTranslations] = React.useState<AvailableTranslation[]>([]);

    React.useEffect(() => {
        fetchAvailableTranslations().then(setTranslations).catch(() => {
            // Without any translation, there's nothing to select
        });
    }, []);

    if (translations.length === 0) {
        return null;
    }

    return (
        <ListItem
            onClick={(e) => e.stopPropagation()}
            sx={{
                userSelect: "none"
            }}
        >
            <ListItemIcon>
                <LanguageIcon/>
            </ListItemIcon>
            <ListItemText primary="Language"/>
            <Select
                variant="standard"
                value={getLanguage()}
                onChange={(e) => {
                    setLanguage(e.target.value);
                }}
                inputProps={{
                    "aria-label": translate("Language")
                }}
            >
                {[{id: DEFAULT_LANGUAGE, language: "English"}, ...translations].map(({id, language}) => {
                    return (
                        <MenuItem key={id} value={id} translate="no">{language}</MenuItem>
                    );
                })}
            </Select>
        </ListItem>
    );
};

export default LanguageSelector;
