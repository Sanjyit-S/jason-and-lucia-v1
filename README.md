# Lucia

A Windows 11 desktop co-pilot. Tap **Ctrl + Shift** in another app to read its active window. The glass overlay appears near the pointer with three actions. Hold the same keys for a second to ask for a voice edit.

![Lucia showing three actions for a redacted sample traceback](docs/lucia.png)

## Start

Install Node.js 24 or newer with npm. Double-click **Lucia.cmd**. The first launch downloads Electron. For development, use `npm ci` then `npm start`. Windows PowerShell 5.1, a Windows OCR language pack and permission to run the local worker script are required. Quit from the tray.

Lucia works with local Windows OCR, rule-based routing and an encrypted text history. For summaries, code suggestions, translation, study help, unstructured table extraction and writing, install [Ollama](https://ollama.com/download/windows), run `ollama pull llama3.1:8b` and keep the local service running. The app calls the loopback address on port 11434. No ChatGPT credentials are needed.

For the custom offline English voice, use Python 3.10–3.13 and run `powershell.exe -NoProfile -File setup-voice.ps1` from this folder, then restart Lucia. Setup creates a local virtual environment and verifies the [Kokoro model files](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0). Lucia mixes three speech styles. The built-in alternative uses a Windows voice. Settings includes **Test voice** and a spoken responses toggle.

## Controls

| Gesture | Result |
| --- | --- |
| Tap Ctrl + Shift, releasing both | Capture the active app. Adding another key before the hold threshold cancels the tap. |
| Hold for one second | Start local English speech recognition. Speak after “Listening…” appears. It ends on silence or times out. |
| Ctrl + Shift + Space | Focus the history search. Try “API limit 20 minutes ago”. |
| Click Lucia after capture | Inspect the redacted text or choose another action. |
| Crop icon | Drag over part of the same source window to replace the working context. The original capture remains in history. |
| Graph or clock icon | Explore links across the last twelve session captures or view recent actions. |
| Pin | Keep a result on top and drag its header to reposition it. |
| Esc or × | Dismiss the overlay and interrupt pending reasoning or speech. A confirmed write can still complete. |

Voice commands use Windows desktop speech recognition with an installed English recognizer and microphone access. Say “summarize”, “translate to Telugu”, “make it shorter”, “draft a reply”, “find the error”, “extract tasks”, “explain this”, “copy text”, “read aloud” or “cancel”.

## Workflows

- Capture a traceback, then a message within five minutes. Lucia looks through the last five captures and offers a draft about the earlier error. Review suggested patches before copying. GitHub previews target the public repository **Sanjyit-S/jason-and-lucia**.
- For meetings, review the inferred date in local time. A bare 1–7 means afternoon. Calendar checks the primary calendar for 30 minutes, then checks again on confirmation. Add a guest address to send an invitation.
- Save profile values in Settings. Fill profile uses Windows UI Automation on accessible web forms. Review fields before filling. Only empty, enabled, visible fields whose English labels match the profile are eligible. The user submits the form.
- For tables, snip the printed values. Inspect CSV, JSON or the Sheets preview. Irregular layouts can require local model reconstruction, which can misread cells. Charts need visible value labels.
- Find docs sends the reviewed search term to Wikipedia, PyPI, npm or man7. CLI input takes a command and flag such as `ls --all`.

## Connections and data

For Calendar, GitHub and Sheets, configure your own connected accounts in a Composio project. Enter that project's API key and user ID in Settings or set `COMPOSIO_API_KEY` and `COMPOSIO_USER_ID` before starting Lucia. The [Composio execution API](https://docs.composio.dev/reference/api-reference/tools/postToolsExecuteByToolSlug) receives action-specific arguments. A connection in a separate chat client does not automatically authorize this app. Check your project's service limits before using those actions.

Lucia uses a local modifier watcher. It checks for other pressed keys to suppress chords. It stores no keystroke history. Password manager, private window and financial-site blocking uses process names, titles, browser accessibility metadata and a configurable block list. Detection is heuristic. Unsupported app surfaces, hidden indicators, OCR errors and unlabeled secrets can cause missed matches. Use the block list for sensitive apps. Images stay in memory in the Windows worker. Lucia masks recognized secrets in text before storage and model use. It sends no screenshot to a remote service.

Windows user encryption protects `memory.bin` in Electron's Lucia user-data folder. It contains capture history, preferences, profile, optional credentials and up to 500 audit entries. Clear capture history in Settings to erase captures and graph links. Activity supports restoring the last plain-text clipboard when unchanged, closing created issues and cancelling created meetings. Sheet appends, notifications and field edits require manual correction. The action panel opens without requesting focus. Search, settings and editable forms deliberately take keyboard focus.

## Verify

- `npm test` runs local routing, privacy, table, history and simulated service tests.
- `npm run smoke` opens a synthetic error window and checks OCR, HUD focus, masking, history, settings, cancellation and cross-window suggestions in an isolated profile.
- `powershell.exe -NoProfile -File worker.ps1 -Check` runs a Windows OCR probe.
- `.venv\Scripts\python.exe voice.py --check` synthesizes an in-memory sample without playing it.

[Research and engineering tradeoffs](docs/skydive.md) · [OpenSky reference](https://github.com/saadkamal/opensky)

Lucia uses the supplied Lucia glass patch, including its icon, filters and styling, adapted from the MIT-licensed OpenSky project. See [LICENSE](LICENSE). The dataset informed the design. Model weights and local history are excluded from source control.
