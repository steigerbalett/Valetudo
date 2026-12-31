# Translations

All texts in the code are english. A translation is a single JSON file that maps these to another language.
Texts without a translation are displayed in english.

```json
{
  "language": "Deutsch",
  "translations": {
    "Dark mode": "Dunkel",
    "Current robot time: {0}": "Aktuelle Roboterzeit: {0}"
  }
}
```

- `language` is what is displayed in the language selection in the menu
- The name of the file is the language code, such as `fr.json` or `pt-BR.json`
- `{0}`, `{1}` etc. are placeholders for values, icons or links. They can be moved around or left out
- Line breaks don't matter in the english text. For lists, they are needed in the translation (`\n- foo\n- bar`)
- A translation must not be the same as the english text of something else that is translated differently

## Adding a translation

The robot offers every valid file it finds in one of these two locations. The browser only needs to be reloaded.

- `frontend/public/locales/` in this repository, which then becomes a part of the build
- `valetudo_locales/` next to the config file on the robot, which usually is `/data/valetudo_locales/`.
  There is no need to build anything for that. It can also contain just a few texts to replace these of a built-in translation

By default, the language of the browser is used if there is a translation for it.

## Tools

```
node util/i18n/extract.mjs               # Writes a template with all texts to build/translation_template.json
node util/i18n/extract.mjs --check de    # Lists new texts that are missing from de.json
node --test util/i18n/translator_test.mjs
```

## How it works

The components don't know about any of this. Webpack replaces the JSX runtime of React with `frontend/src/i18n/jsx-runtime.ts`,
which looks up the texts right before they are displayed. That way, changes to the components don't need to consider translations.

If something should never be translated, add `translate="no"` to the element that directly contains the text.
Texts that don't end up in JSX need to be wrapped in `translate()`.
