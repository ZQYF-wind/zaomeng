# Result: Zao Meng Wu Shuang Helper V1.0

## Setup
1.  Open terminal in this folder.
2.  Install dependencies:
    ```bash
    npm install
    ```
    *Note: If `robotjs` fails to install due to missing C++ tools on Windows, run terminal as Admin and try: `npm install --global --production windows-build-tools` or remove `robotjs` from package.json if you don't need keyboard simulation.*

## Development
Run the app in debug mode:
```bash
npm start
```
This will open two windows:
1.  **Game Window**: Loads the 4399 Game.
2.  **Control Panel**: Your interface to toggle hacks.

## Usage
1.  Wait for the game to load completely.
2.  Once you enter the battle/world, check the "Control Panel" logs. It should say "Engine Found" or similar.
3.  Adjust sliders:
    -   **Damage**: Careful with high values (>500), it might trigger server checks.
    -   **WuShuang**: Keeps your gauge full.
4.  **Auto Bot**: Simulates 'J' (Attack) and 'D' (Move Right).

## Build (.exe)
To package this into a standalone executable:

```bash
npm run dist
```
The output `.exe` will be in the `dist/` folder.

## Disclaimer
This tool is for learning purposes only. Do not use for malicious intent.
