# Garmin Face Studio

*English summary: a visual editor for Garmin watch faces (Venu Sq 2), running in your browser from a small local Python server. Drag data blocks and animations onto the screen, define scenarios ("when I'm sedentary, show…"), simulate them with fake or live data, read web sources (JSON/CSV) like Clawdmeter does, then build, run in the Garmin simulator or copy to the watch with one click. It generates a complete Connect IQ (Monkey C) project. Windows only for now. Guide below in Italian.*

Editor visuale per quadranti Garmin (Venu Sq 2), in stile compositore di stampa di QGIS. Disegni il quadrante, decidi cosa succede in ogni situazione (**scenari**), lo **simuli** con dati finti o veri e con un clic lo compili, lo apri nel simulatore Garmin o lo copi sull'orologio. Non serve scrivere codice: lo Studio genera un progetto Connect IQ completo, che puoi anche aprire e modificare a mano.

> Progetto non ufficiale, non affiliato a Garmin né ad Anthropic.

## Requisiti

| Cosa | Dove trovarlo |
|---|---|
| **Windows 10/11** | L'installazione sull'orologio e il simulatore usano strumenti di Windows. L'editor gira nel browser |
| **Python 3.8+** con **Pillow** | [python.org](https://www.python.org/downloads/) (spunta *Add python.exe to PATH*), poi `pip install pillow` |
| **Java** (JDK 17+) | per esempio [Adoptium Temurin](https://adoptium.net) |
| **SDK Connect IQ** | dall'*SDK Manager* di [developer.garmin.com/connect-iq/sdk](https://developer.garmin.com/connect-iq/sdk/): installa l'ultimo SDK e, in *Devices*, il **Venu Sq 2** |
| **Chiave sviluppatore** | vedi sotto. Firma i quadranti: conservala, serve la stessa per aggiornare un quadrante già installato |

**Creare la chiave** (una volta sola), da Git Bash:

```sh
mkdir -p ~/.clawdwatch && cd ~/.clawdwatch
openssl genrsa -out developer_key.pem 4096
openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt
```

Lo Studio la cerca in `%USERPROFILE%\.clawdwatch\developer_key.der`, la stessa cartella usata dai progetti gemelli [Clawdmeter per Garmin](https://github.com/Alexprox7/clawdmeter-garmin) e [Bunker OS](https://github.com/Alexprox7/bunker-os).

## Avvio

Scarica il progetto (`git clone https://github.com/Alexprox7/garmin-face-studio.git`, oppure *Code → Download ZIP* su GitHub).

Doppio clic su **`Avvia Studio.cmd`**, oppure `python studio/server.py`. Si apre il browser su http://127.0.0.1:8765: lo Studio è raggiungibile solo da questo PC. Per chiuderlo chiudi la finestra nera.

In alto a destra tre spie dicono se è tutto pronto: **SDK**, **Chiave** e **Orologio** (collegato via USB). Verdi = pronti.

## Il tuo primo quadrante in 10 minuti

1. **Parti:** al primo avvio scegli *Parti da un quadrante vuoto*, oppure **Nuovo** dalla barra in alto.
2. **Aggiungi i dati:** nella colonna *Dati pronti* a sinistra clicca *Ora*, *Data*, *Passi*, *Battito*, *Batteria*. Ogni blocco si mette nel primo spazio libero.
3. **Sistemali:** trascinali sullo schermo. Le guide magenta compaiono quando sei allineato al centro o a un altro elemento. Le maniglie ridimensionano.
4. **Personalizza:** clicca un elemento. Nella scheda *Proprietà* a destra cambi testo, colore, font e allineamento. Un clic su uno spazio vuoto mostra le proprietà del quadrante: nome, sfondo, ID app.
5. **Aggiungi un'animazione:** trascina una GIF (meglio se pixel art con sfondo trasparente) sulla finestra.
6. **Falla reagire:**
   - scheda *Scenari* → *+ Aggiungi scenario* → *Sedentario*;
   - seleziona l'animazione e, in *Quando si vede*, spuntala solo per *Sedentario*;
   - prova lo scenario cliccandone il nome sopra lo schermo, oppure muovendo il cursore *Sedentarietà* nella scheda *Simulazione*.
7. **Controlla:** la scheda *Controlli* segnala testi troppo lunghi, elementi fuori schermo, memoria e pixel accesi nello schermo sempre acceso.
8. **Salva:** `Ctrl+S`. I progetti finiscono in `studio/projects/`.
9. **Prova:** *▶ Prova nel simulatore* compila e apre il simulatore Garmin.
10. **Installa:** collega l'orologio via USB e premi *⌚ Installa sull'orologio*. Poi **scollega il cavo**, tieni premuto il quadrante e scegli il tuo.

## Il modello Clawd (Clawdmeter)

Il modello *clawd* ricostruisce il quadrante di [Clawdmeter per Garmin](https://github.com/Alexprox7/clawdmeter-garmin) (ispirato a [Clawdmeter](https://github.com/HermannBjorgvin/Clawdmeter)): uso di Claude Code e "Claude ti cerca", con le animazioni di Clawd. Clawd è la mascotte di Anthropic e le sue animazioni **non sono incluse**. Per scaricarle e creare il progetto completo:

```sh
python studio/fetch_clawd.py
```

Lo script:

- scarica le animazioni dal repository di Clawdmeter, fermo a un commit preciso, controllandone l'impronta;
- crea il progetto `Clawd` (*Apri → Clawd*);
- se sul PC c'è il bridge di Clawdmeter, ci mette già il tuo canale privato. Altrimenti sostituisci `IL-TUO-CANALE` nella scheda *Dati web*.

## L'interfaccia

| Zona | A cosa serve |
|---|---|
| **Barra in alto** | Nuovo (da modello), Apri, Salva (in `studio/projects/`); nel menu ⋯ Salva con nome, Importa / Esporta `.json`. Poi Annulla / Ripeti, zoom, griglia, aggancio, margini. **❔ Guida** apre la guida passo-passo, **&lt;/&gt;** mostra il Monkey C generato. **▶ Prova nel simulatore** e **⌚ Installa sull'orologio** compilano da soli |
| **Dati pronti** (sinistra) | Un clic aggiunge un blocco già impaginato (ora, data, passi con barra, battito, batteria, Body Battery, stress, calorie, notifiche, piani), sistemato nel primo spazio libero |
| **Elementi** | Testo / dato, Ora pixel, Barra, Rettangolo, Pannello (cornice con titolo), Animazione, Linee CRT |
| **Spie in alto** | SDK, Chiave, Orologio: verdi = pronti. "Installa" avvisa se l'orologio non è collegato |
| **Livelli** | Ordine di disegno (in alto = sopra), ▲▼ per riordinare, 🔒 blocca, ● nascondi. Pallini colorati = scenari in cui l'elemento compare; AOD = schermo sempre acceso; ✱ = lampeggia |
| **Barra scenari** (sopra lo schermo) | Mostra lo scenario attivo; un clic su uno scenario lo **forza** in anteprima. Poi: Sveglio / Sempre acceso, 👁 Sguardo (alzi il polso), ↩ Ritorno al quadrante (da un'attività o un menu) |
| **Schermo** | Trascina per spostare, maniglie per ridimensionare. Guide magenta = allineato al centro o ai bordi di un altro elemento |
| **Schede a destra** | Proprietà · Scenari · Simulazione · Dati web · Animazioni · Controlli |

**Tasti:** frecce = sposta di 1 px (Maiusc = 10), Canc = elimina, Ctrl+D = duplica, Ctrl+Z / Ctrl+Y, Ctrl+S, Esc = deseleziona, doppio clic su un livello = rinomina.

**Importare da watchfacebuilder.com non è possibile.** Il sito fornisce solo il quadrante già compilato (`.prg` / `.iq`), non un progetto modificabile né il codice.

## Concetti

**Testi con dati.** Nel testo, `{variabile|filtro}` viene sostituito dal valore. Esempio: `Passi {act.steps} / {act.stepGoal}`. Il pulsante "+ inserisci" li scrive per te.

- **Variabili:**
  - tempo: `time.hour`, `time.min`, `date.dow`, `date.day`, `date.month`;
  - attività: `act.steps`, `act.stepGoal`, `act.calories`, `act.moveBar` (sedentarietà 0–5), `act.floors`;
  - salute: `hr`, `bodyBattery`, `stress`;
  - dispositivo: `battery`, `notifications`, `phone`;
  - automatiche: `now` (ora Unix), `awake`;
  - dati web: `web.<sorgente>.<campo>` e `web.<sorgente>._at`.
- **Filtri:**
  - `02` (07), `0` / `1` / `2` decimali, `upper`;
  - su orari Unix: `countdown` (tempo mancante, "2h05"), `ago` (tempo trascorso), `time` (HH:MM), `day` (giorno della settimana).
- Un dato che manca appare come `--`.

**Scenari.** Elenco ordinato: vince il primo, dall'alto, con le condizioni vere ("tutte vere" oppure "almeno una"). Quello senza condizioni fa da riserva.
- "+ Aggiungi scenario" offre quelli pronti: Sedentario, Batteria scarica, Notte (23–7), Obiettivo passi, Battito alto, Notifiche, Stress alto, Telefono scollegato.
- Una condizione può confrontare due dati, per esempio `act.steps ≥ act.stepGoal`.
- Operatori: = ≠ > ≥ < ≤, *entro N s* (un orario Unix più recente di N secondi), *assente*, *presente*.
- Ogni elemento sceglie in Proprietà → "Quando si vede" in quali scenari compare (nessuno = sempre), se è per lo schermo sveglio, sempre acceso o entrambi, e se lampeggia.
- Esempio: scenario "Ferito" con `act.moveBar ≥ 1`, che mostra un'animazione diversa.

**Dati web (come Clawdmeter).** Ogni sorgente è un indirizzo **https** che l'orologio interroga tramite il telefono ogni 5 minuti.
- *Testo/CSV:* prefisso + valori separati. Esempio, il canale ntfy di Clawd: `v1,42,…`.
- *JSON:* per ogni campo indichi il percorso. Esempio: `current.temperature_2m`.
- "▶ Prova adesso" scarica davvero l'indirizzo, mostra cosa arriva e i campi letti; "Usa questi valori" li porta nella simulazione.
- Modelli pronti: Clawdmeter (ntfy) e Meteo (Open-Meteo, nessuna chiave richiesta).

**Animazioni.** Il modo più rapido è **trascinare una GIF sulla finestra**: diventa un'animazione al centro dello schermo. Dalla scheda Animazioni puoi anche importare GIF, PNG o Lottie (quelli di Clawd) scegliendo griglia e colori.
- **Quando partono** (Proprietà del progetto: clic su uno spazio vuoto): *a ogni sguardo* oppure *solo al ritorno* sul quadrante (da attività, menu o widget); *in loop* oppure *una volta*. Le opzioni che le fanno girare meno risparmiano un po' di processore. Lo schermo però resta acceso lo stesso tempo, quindi il risparmio di batteria è modesto.
- Scegli la griglia di "pixel grandi" (massimo 63×63) e i colori: automatici, oppure i tuoi 4 (il primo è l'"inchiostro" per i quasi-neri).
- Dopo l'importazione i colori si cambiano dal vivo, senza riconvertire.
- Un elemento Animazione con più animazioni le alterna a ogni sguardo. Clawd lo usa per portatile → lente → granchio.

**Controlli.**
- Percentuale di pixel accesi nello schermo sempre acceso, per ogni scenario: Garmin chiede circa il 10% massimo, per non rovinare l'AMOLED.
- Memoria stimata (limite 128 KB).
- Testi più larghi del riquadro, elementi fuori schermo, font numerici con lettere, variabili sconosciute, indirizzi non https, scenari senza elementi.

## Fedeltà dell'anteprima

- I font sono Roboto Condensed e Yantramanav (quelli dell'orologio), calibrati sulle misure reali del Venu Sq 2 presenti nel codice. Senza internet il browser usa un font sostitutivo e l'anteprima è meno precisa.
- Scenari, filtri, lampeggi, animazioni e spostamento anti-bruciatura seguono le stesse regole del codice generato (`generator.py`).
- **Differenze note:**
  - i nomi dei giorni sull'orologio seguono la lingua impostata sull'orologio;
  - l'arrotondamento degli angoli dello schermo è indicativo;
  - le animazioni sull'orologio girano solo per ~10 s dopo che giri il polso.

## File

| File | Cosa fa |
|---|---|
| `server.py` | server locale + API (salvataggio, importazione animazioni, generazione, compilazione, simulatore, installazione USB, test URL) |
| `generator.py` | progetto JSON → progetto Connect IQ completo in `studio/out/<nome>/` |
| `sprites.py` | GIF / PNG / Lottie → frame compressi (3 byte per segmento orizzontale) |
| `fetch_clawd.py` | scarica le animazioni di Clawd e crea il progetto `Clawd` |
| `web/` | l'editor (HTML + JS, nessuna installazione) |
| `templates/` | modelli: `clawd` (senza animazioni) e `vuoto` |
| `projects/` | i tuoi progetti salvati (ignorati da git) |

**Due quadranti con lo stesso ID app si sostituiscono sull'orologio.** "Nuovo da modello" ne genera sempre uno nuovo. Per una copia indipendente: *Proprietà del progetto → ID app → nuovo*.

## Licenza

MIT (vedi `LICENSE`). Font dell'anteprima: Roboto Condensed e Yantramanav, caricati da Google Fonts.
