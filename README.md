# Speaking Mastery Protocol app

Vocab Expansion Training and Pronunciation Training in one app, with one sign-in, one list of learners and one admin.
The two original apps, their Google Sheets and their Apps Script projects are separate and are not used or changed by this one.

## How it works

- **Admin:** a switch at the top of the page moves between the two consoles. The learner that is open in one opens in the other. Learner > Settings > App access decides which apps a learner can open.
- **Learners:** with both apps they get the same switch. With one app they see only that app, with no switch.
- A learner created in a console gets access to that app. Add the other one under App access.

| Path | What it is |
|---|---|
| `index.html`, `css/app.css`, `css/rules.css`, `css/assign.css`, `js/assign.js` | Vocab Expansion |
| `pronunciation/` | Pronunciation Training, kept in its own sealed part of the page so its styles cannot affect Vocab Expansion |
| `js/smp.js`, `css/shell.css` | The switch and app access |
| `apps-script/Code.gs` | The backend for both apps, plus the one-time import |
| `tests/` | Checks against the original apps |

## Set up (once)

1. Create a **new blank Google Sheet**. Open Extensions > Apps Script and replace everything in `Code.gs` with `apps-script/Code.gs`. Save.
2. In Project Settings > Script Properties, add:

| Property | Value |
|---|---|
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | The admin sign-in for this app |
| `VOCAB_SHEET_ID` | From the address of the live Vocab Sheet: the part between `/d/` and `/edit` |
| `PRON_SHEET_ID` | The same, from the live Pronunciation Sheet |
| `PRON_PEPPER` | Copy the value of `PEPPER` from the Script Properties of the live Pronunciation script. It lets learners keep their 5-digit code |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional, only for deck suggestions |

3. Run `previewImport` and read the log. It shows which learners will be joined and writes nothing.
   - The same username in both apps is treated as one person. That learner signs in with their Vocab password.
   - For one person with two different usernames, add the property `IMPORT_LINKS`, for example `{"pronunciation username": "vocab username"}`. For two different people who share a username, use `""` as the value.
4. Run `importLiveData`. It copies all learners, decks, words and history, and only reads the live Sheets.
5. Deploy > New deployment > Web app, execute as **Me**, access **Anyone**. Copy the address that ends in `/exec`.
6. In `index.html`, replace the `DEFAULT_API` address with it.

The import is a snapshot. Practice done in the old apps afterwards is not carried over, so before moving learners for real, repeat steps 1 to 6 with a fresh Sheet, or import only on the day of the move.

After later changes to `Code.gs`, use Deploy > Manage deployments > Edit > New version, which keeps the same address.

## Adding another skill later

Add its key to `SMP_APPS` and `SMP_APP_NAMES` in `Code.gs` and to `apps` in `js/smp.js`, then handle opening it in `open()` in the same file.

## Tests

They need Node, Playwright and copies of the two original apps.

    node tests/backend.test.js <vocab Code.gs> <pronunciation Code.gs>
    node tests/ui.test.js <vocab folder> <pronunciation folder> <output folder>
