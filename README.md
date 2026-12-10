# Eden

Assistente AI locale per Chrome. Eden conserva conversazioni, allegati e modelli nel browser. Il server HTTP è scritto in Python e usa la sola libreria standard. L’inferenza gira con Transformers.js e ONNX Runtime Web in un Web Worker.

## Requisiti

Servono Python 3.11 o successivo, Node.js 22 o successivo per compilare il frontend e una versione recente di Chrome. Su un PC con 16 GB di RAM, parti dai modelli compatti del catalogo.

## Windows con WSL 2 e Ubuntu

1. Se WSL non è ancora installato, apri PowerShell come amministratore ed esegui il comando seguente. Riavvia Windows se richiesto, avvia Ubuntu e completa la creazione dell’utente.

   ```powershell
   wsl --install -d Ubuntu-24.04
   ```

   Se hai già Ubuntu, esegui `wsl --list --verbose` in PowerShell e controlla che la colonna `VERSION` riporti `2`. Per convertire una distribuzione WSL 1, usa `wsl --set-version Ubuntu-24.04 2` con il nome esatto riportato nell’elenco.

2. Nel terminale Ubuntu installa Git, Python e i certificati. Il pacchetto `python-is-python3` rende disponibile il comando `python` usato dalla build.

   ```bash
   sudo apt update
   sudo apt install -y ca-certificates curl git python3 python-is-python3
   python --version
   ```

3. Installa Node.js 24 LTS con nvm. Se hai già nvm, esegui solo i comandi a partire da `nvm install 24`.

   ```bash
   git clone --branch v0.40.3 --depth 1 https://github.com/nvm-sh/nvm.git "$HOME/.nvm"
   export NVM_DIR="$HOME/.nvm"
   . "$NVM_DIR/nvm.sh"
   nvm install 24
   nvm alias default 24
   node --version
   npm --version
   ```

   Per ritrovare nvm nei nuovi terminali Bash, aggiungi le righe `export NVM_DIR="$HOME/.nvm"` e `. "$NVM_DIR/nvm.sh"` in fondo a `~/.bashrc`.

4. Clona il repository nel filesystem di Ubuntu, ad esempio in `~/progetti`, quindi compila e avvia Eden. Se hai già il checkout dentro WSL, entra nella sua cartella e parti da `npm ci`.

   ```bash
   mkdir -p ~/progetti
   cd ~/progetti
   git clone https://github.com/74m15/codex_chat_eden.git
   cd codex_chat_eden
   ONNXRUNTIME_NODE_INSTALL=skip npm ci
   npm run build
   python serve.py
   ```

   L’opzione `ONNXRUNTIME_NODE_INSTALL=skip` salta il download delle librerie native opzionali per Node.js. WebGPU viene eseguito da Chrome su Windows.

5. Lascia aperto il terminale Ubuntu e apri `http://localhost:3000` in Chrome su Windows. Se la pagina non si apre, verifica da un secondo terminale Ubuntu con `curl -I http://127.0.0.1:3000/`. Se la porta è occupata, usa `python serve.py --port 3001` e apri `http://localhost:3001`.

## Windows senza WSL

Per installare i prerequisiti con WinGet, esegui in PowerShell:

```powershell
winget install --id Git.Git --exact
winget install --id OpenJS.NodeJS.LTS --exact
winget install --id Python.Python.3.12 --exact
```

Riapri PowerShell, verifica `node --version` e `python --version`, quindi esegui dalla cartella del repository:

```powershell
npm ci
npm run build
python serve.py
```

Apri `http://localhost:3000` in Chrome.

## Linux

Dalla cartella del repository, con le versioni di Python e Node.js indicate sopra:

```sh
ONNXRUNTIME_NODE_INSTALL=skip npm ci
npm run build
python serve.py
```

Una volta compilata l’app, per avviarla su un altro computer bastano Python, `serve.py` e la cartella `dist/`. Il server ascolta sulla sola interfaccia locale per impostazione predefinita. Mantieni lo stesso indirizzo e la stessa porta per ritrovare i dati salvati.

## Modelli e uso offline

- **Qwen 2.5 · 0.5B** è il modello del catalogo per testo e documenti. **Gemma 4 · E2B Q4** e **SmolVLM · 256M** accettano anche immagini. In **Motore locale**, seleziona il modello e scegli **Scarica modello**. Per il download servono Hugging Face e gli host da cui distribuisce i pesi. I messaggi e gli allegati non vengono inviati a questi servizi.
- L’installazione iniziale salva i file del modello nella Cache Storage. Il service worker conserva anche l’app e i runtime WebAssembly. Dopo aver completato il download puoi disconnetterti da Internet. Se la cache dell’app è pronta, puoi ricaricare la pagina anche a server Python spento.
- **Auto** tenta WebGPU e usa CPU/WebAssembly quando l’adattatore è assente. Se inizializzazione o generazione falliscono su WebGPU, Eden riprova su CPU con gli stessi pesi. Gli embedding esportati con `GatherBlockQuantized` richiedono WebGPU con il runtime incluso. Puoi scegliere un dispositivo specifico nelle impostazioni della conversazione.
- Per **Gemma 4** su un browser con WebNN, **NPU · WebNN ibrido (sperimentale)** prova WebNN e rende disponibile WebGPU in ogni sessione per operazioni come `GatherBlockQuantized`, anche quando compaiono nel decoder. Se ONNX Runtime segnala un errore per quest’operazione o per il trasferimento dei tensori, Eden mostra un avviso e riprova su WebGPU. La prova riusa i pesi già installati. La compatibilità delle operazioni WebNN dipende dal browser e dal driver della NPU.
- Le impostazioni della conversazione includono la modalità d’uso, le istruzioni, la temperatura, top-p e il limite dei token generati. Per aprire la guida di un parametro, usa l’icona accanto al suo nome.
- I PDF vengono letti localmente quando contengono testo selezionabile. Eden passa al modello fino a sei estratti scelti in base al messaggio, con i riferimenti di pagina. L’estrazione è limitata a 150 pagine e 240.000 caratteri. Per una scansione, allega la pagina come immagine. L’app accetta anche TXT, Markdown, PNG, JPEG e WebP, con un massimo di 30 MB per file e tre immagini per messaggio. Le risposte sono testuali e si possono scaricare in Markdown.
- Cronologia e allegati rimangono nel profilo Chrome in uso. Cancellare i dati del sito cancella anche la cronologia e i modelli installati.

## Importazione ONNX

Scegli **Importa ONNX** e seleziona la cartella che contiene `config.json`, `tokenizer.json`, `tokenizer_config.json` e `onnx/`. Usa un’esportazione Transformers.js con template di chat. Eden supporta modelli autoregressivi con cache KV e sessione `onnx/model*.onnx`, oltre alle architetture visive SmolVLM e Idefics3 con:

- `preprocessor_config.json` e `processor_config.json`.
- `onnx/embed_tokens*.onnx`, `onnx/vision_encoder*.onnx` e `onnx/decoder_model_merged*.onnx`.

Per **Gemma 4 E2B**, usa l’esportazione [ONNX Community](https://huggingface.co/onnx-community/gemma-4-E2B-it-ONNX). Servono `processor_config.json`, il template di chat (`chat_template.jinja` se fornito separatamente), `onnx/decoder_model_merged_q4.onnx`, `onnx/embed_tokens*.onnx`, `onnx/vision_encoder*.onnx` e `onnx/audio_encoder*.onnx`. Transformers.js inizializza anche la sessione audio dell’architettura multimodale.

Mantieni i nomi delle varianti e gli eventuali dati esterni dell’esportazione. L’importazione prova a inizializzare le sessioni con il dispositivo scelto e conserva i risultati nel browser. Usa **CPU** se il modello o la GPU richiedono un profilo diverso da quello selezionato.

## Integrazione futura con Python nel browser

`src/engine.js` è il client di trasporto. Le richieste al worker usano `postMessage` con `{ id, action, spec, settings, context, download }`. `prepare` inizializza il modello, `generate` riceve la trascrizione e gli eventuali allegati immagine come `Blob`. Le risposte includono l’ID della richiesta e un evento `device`, `progress`, `token`, `done` o `error`. Se il client riavvia l’elaborazione su CPU, emette `fallback` prima dei nuovi token.

Un worker Pyodide o MicroPython potrà occuparsi di strumenti locali o trasformazioni, usando un bridge JavaScript che inoltra le richieste a questa interfaccia. Per eseguire un worker Python offline, i suoi artefatti andranno inclusi in `dist/` e nella precache. L’attuale applicazione non carica un interprete Python nella scheda.
