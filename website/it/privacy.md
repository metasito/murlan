<!-- translates legal/PRIVACY.md at 658a0c87d680 -->

# Murlan — Informativa sulla privacy

*Ultimo aggiornamento: 2026-12-30*

Murlan è un gioco di carte. Questa informativa descrive che cosa raccolgono l'app e il suo server, perché, per quanto tempo lo conservano e come farlo cancellare. Corrisponde al codice che fa funzionare il servizio alla data indicata sopra. È pubblicata a `/privacy` all'indirizzo del servizio stesso, quello a cui si collega l'app, con accanto le condizioni d'uso a `/terms`; entrambe si aprono dalle Impostazioni dell'app e dal modulo di registrazione.

## Chi è il responsabile

Il titolare del trattamento dei dati descritti qui è lo sviluppatore di Murlan Royale: **Ylber Meta**, Svizzera, raggiungibile all'indirizzo indicato sotto Contatti.

## Che cosa raccogliamo

**Il tuo account.** Per creare un account servono un nome utente, una password e un indirizzo email. La password è conservata solo come hash con salt: la password vera e propria non la abbiamo mai. Insieme a questi conserviamo se l'email è stata confermata, la data di registrazione, l'ultima volta che eri online, se ti è già stato proposto il tutorial, se l'account è amministratore del servizio, la data in cui è stato sospeso, se lo è, e un codice amico di sei caratteri generato alla registrazione, che per ora nessuna funzione usa.

**Accedi con Apple.** Su iPhone o iPad puoi accedere con Apple, e allora l'account non ha una password finché non ne imposti una. Apple ci comunica un identificativo che ha creato per te nelle nostre app e l'indirizzo email che hai scelto di condividere, che può essere uno che nasconde il tuo; non vediamo mai la tua password Apple e non chiediamo il tuo nome. Conserviamo l'identificativo, perché tu ritrovi lo stesso account, l'indirizzo e un token che serve soltanto a chiedere ad Apple di sciogliere il collegamento quando elimini l'account.

**Email.** Il tuo indirizzo serve esattamente a due cose: confermare che è tuo e reimpostare la password se la dimentichi. L'unica eccezione sono gli amministratori del servizio, il cui indirizzo riceve anche gli avvisi di segnalazione descritti più sotto. Non mandiamo newsletter, pubblicità o notifiche di gioco per email, e non vendiamo né condividiamo mai il tuo indirizzo. Finché una conferma o una reimpostazione è in corso conserviamo l'hash del codice monouso. Quando usi il codice viene segnato come usato; l'hash viene cancellato alla scadenza, pochi minuti dopo.

**Notifiche push.** Se le attivi, possiamo avvisarti quando un amico ti invita a una partita. È l'unica notifica che mandiamo: niente promemoria di turno né risultati. Nell'app il tuo dispositivo registra un token presso il servizio push di Expo; conserviamo il token, la piattaforma (iOS o Android) e la lingua dell'app, e nient'altro del tuo dispositivo. Per registrarsi, l'app dà a Expo anche il token che Apple o Google ha assegnato al dispositivo e un numero casuale creato per questa installazione; un iPhone conserva quel numero nel portachiavi, che l'eliminazione dell'app potrebbe non svuotare. In un browser, è il browser a iscriversi al servizio push del suo produttore (Google, Mozilla, Apple o Microsoft) e a darci un indirizzo presso quel servizio e due chiavi con cui ogni notifica viene cifrata; conserviamo questi dati e la tua lingua.

**Le partite in corso.** Mentre sei a un tavolo conserviamo in quale stanza sei, la stanza stessa e lo stato della smazzata che vi si gioca, carte comprese, così la partita sopravvive a una disconnessione o a un riavvio del server. La smazzata viene cancellata quando il tavolo si scioglie e comunque da una pulizia dopo 24 ore, che raccoglie anche una partita che un riavvio ha lasciato senza nessuno a chiuderla. Stanza e posto seguono la stessa via, quindi durano fino a un giorno più della partita.

Quando il servizio gira su più di un server e tu sei collegato a un server diverso da quello che gestisce il tuo tavolo, i messaggi del tavolo per te (lo stato del tavolo, compresa la tua mano) passano dall'uno all'altro attraverso l'archivio che i nostri server condividono. I messaggi di ogni server aspettano lì in una coda che tiene circa i 24.000 più recenti ed elimina i più vecchi solo quando ne arrivano di nuovi: un messaggio quindi non è cancellato alla consegna e può restare finché quel server è in funzione, più a lungo quando il servizio è tranquillo. La coda viene cancellata entro 2 minuti dallo spegnimento del suo server. Finché un solo server risponde a tutti, non vi passa nulla.

**Dati sociali e partite finite.** L'elenco degli amici, gli inviti in sospeso, lo storico, i punteggi, le statistiche e gli obiettivi sono conservati nel tuo account perché il gioco funzioni e tu possa vedere i tuoi progressi. Ogni smazzata finita è conservata anche come replay per 14 giorni, perché chi l'ha giocata possa rivederla (una partita di più smazzate lascia più replay); poi viene cancellata automaticamente.

**Blocchi e segnalazioni.** Se blocchi un giocatore, teniamo traccia del blocco finché non lo togli o finché uno dei due account non viene eliminato. Se segnali un giocatore, conserviamo il motivo scelto, le parole che aggiungi e l'account segnalato con il nome utente che aveva in quel momento, perché un amministratore del servizio possa esaminare la segnalazione e agire. Gli amministratori ricevono per email solo l'avviso che c'è una segnalazione da leggere, senza nomi e senza le tue parole. Un amministratore può sostituire un nome utente offensivo con uno neutro, oppure sospendere l'account: la sospensione chiude le sue sessioni, libera il suo posto, cancella i suoi token push e le iscrizioni dei browser e rifiuta ogni accesso finché non viene revocata. Le segnalazioni sono cancellate dopo 90 giorni, o prima se elimini il tuo account. Una segnalazione su un account eliminato nel frattempo resta, con il nome utente contro cui era rivolta, fino alla fine dei suoi 90 giorni.

**Segnalazioni di errori e problemi.** Quando l'app va in errore, o perde la connessione in un modo che solo il tuo dispositivo può vedere, ci manda un rapporto con il messaggio di errore, la traccia dello stack (compresi i componenti che erano sullo schermo), la versione dell'app, la piattaforma e la schermata in cui eri: mai le tue carte o lo stato della partita. L'invio avviene solo se hai effettuato l'accesso, quindi questi rapporti sono collegati al tuo account. Il modulo dell'app per segnalare un problema manda solo quello che scrivi, più la schermata in cui eri, la versione dell'app, la piattaforma e la lingua: nessun messaggio di errore e nessuna traccia. Entrambi sono conservati per 90 giorni, poi cancellati automaticamente.

**Aggiornamenti dell'app.** A ogni avvio con una connessione, l'app per iPhone e Android chiede a Expo, il cui servizio consegna i nostri aggiornamenti, se c'è una versione più recente del codice del gioco. Lo fa anche se non hai un account. La richiesta porta la piattaforma, la versione che hai e un numero casuale che l'app ha creato per questa installazione; dopo un avvio fallito, anche fino a 1024 caratteri del messaggio di errore. Expo vede il tuo indirizzo IP, come ogni server a cui ti colleghi. Non colleghiamo quel numero al tuo account. Eliminando l'app lo cancelli dal dispositivo, ma un backup del dispositivo che ripristini può riportarlo. La versione web non lo fa.

**Conteggi d'uso.** Il server conta quante volte al giorno avviene ciascuno di pochi passaggi e quanti giocatori diversi lo hanno fatto: iniziare il tutorial, aprire l'app con l'accesso effettuato, prendere posto, l'inizio di una partita, lasciare una smazzata a metà, un'email non partita. Si conservano solo i totali, mai chi c'era dentro, quindi nulla di questo può ricondurre a te. Per contare un giocatore una volta al giorno, il server tiene in memoria quali account ha già contato e lo dimentica quando conta il primo passaggio del giorno dopo o si riavvia. I totali sono cancellati dopo 90 giorni. Non usiamo analisi o tracciamento di terzi: né Google Analytics, né Sentry, né SDK pubblicitari di alcun tipo.

**Registro degli errori del server.** Quando qualcosa non funziona sul nostro server, conserviamo che cosa è fallito, in quale punto del codice, quante volte e un esempio. Numeri di account, indirizzi email, indirizzi di rete e testi citati da una richiesta sono tolti automaticamente prima della registrazione, che non è collegata al tuo account. Un record è cancellato 30 giorni dopo l'ultima volta che l'errore si è verificato.

**Cookie di sessione.** L'accesso imposta un cookie di sessione, così il server sa che sei ancora tu tra una richiesta e l'altra. Viene tolto quando esci, quando elimini l'account e comunque 30 giorni dopo l'emissione. Cambiare la password chiude le altre sessioni e mantiene quella da cui l'hai cambiata; reimpostare una password dimenticata chiude tutte le sessioni dell'account.

**Log del server.** Come ogni servizio web, il nostro server scrive una riga di log per ogni richiesta, tranne che per un file che l'app carica correttamente e per il controllo preliminare dei permessi di un browser. La riga contiene il metodo usato, il codice di stato della risposta e il tempo impiegato, e nulla che ti riguardi. Il tuo indirizzo IP non viene scritto, e nemmeno le intestazioni della richiesta o ciò che hai passato nella query dell'indirizzo. Un indirizzo viene scritto solo se corrisponde a uno dei nostri percorsi, e solo nella forma generale di quel percorso e non come l'hai inviato, quindi un nome, un numero di account o un codice d'invito presenti in un link non vengono scritti; se non corrisponde a nessuno (un file che l'app carica, un nostro indirizzo che non esiste) non si scrive alcun indirizzo, ma solo una di quattro parole fisse nostre che dice quale parte del servizio è stata chiesta, così un file mancante e un estraneo che ci sonda non si leggono allo stesso modo. Una riga di richiesta non nomina nessuno e non contiene nulla da cercare, esportare o cancellare.
Il tuo indirizzo IP arriva comunque al server, perché senza non si può stabilire una connessione di rete, e il nostro limitatore conta le richieste recenti per fermare gli abusi. Conta per indirizzo IP e, per alcune azioni, per l'indirizzo email o il nome utente inviati, da soli o insieme all'indirizzo IP, per l'indirizzo email del tuo account o per l'account stesso, due volte: in un archivio condiviso dai nostri server, sotto un hash con chiave di quel valore e mai il valore stesso, cancellato alla fine della sua finestra; e nella memoria del server che ha risposto, sotto il valore stesso, eliminato entro il doppio della finestra. Mentre una connessione effettua l'accesso, il server tiene anche in memoria quante connessioni simili sono aperte dal tuo indirizzo. L'indirizzo non viene mai scritto in un log.

Altre righe dello stesso log nominano invece un account: ogni messaggio di gioco che il server rifiuta e le azioni sul tuo account come l'accesso o il cambio della password. Riportano il numero del tuo account, e il nome utente quando l'azione lo riguardava, mai l'indirizzo email e mai il contenuto di un rapporto di errore, che resta solo nel database, dove lo raggiungono sia il termine di 90 giorni sia l'eliminazione dell'account; un'email non partita è registrata come motivo del fallimento, senza l'indirizzo. Le righe che nominano un account sono conservate dal nostro fornitore di hosting secondo i suoi termini, non rientrano nei tempi di cancellazione indicati sopra e l'eliminazione dell'account non le rimuove. Se per te è importante, scrivici all'indirizzo qui sotto.

**Sul tuo dispositivo.** L'app conserva alcune cose in locale, che non ci manda: i dati dell'account con cui hai effettuato l'accesso, un'eventuale partita offline in corso, l'ultima stanza online in cui eri, la lingua scelta, se hai visto il tutorial e fino a che punto, e le tue impostazioni: volume di suoni e musica, vibrazione, movimento ridotto, dorso delle carte e panno del tavolo scelti. Lì sta anche il numero di installazione descritto in Aggiornamenti dell'app. Eliminando l'app si cancella tutto. Sul web il browser conserva anche i file del gioco, così si apre senza connessione; cancellare i dati del sito li rimuove.

**L'età indicata dall'account dello store.** Dove la legge lo richiede, per esempio in Texas, in California e in Brasile, l'app per iPhone e Android chiede ad Apple o a Google in quale fascia di età rientra l'account dello store sul tuo dispositivo. La risposta è una fascia, per esempio da 13 a 15 anni, mai una data di nascita, e prima potrebbero chiederti il permesso. La usiamo per una cosa sola: se hai meno di 13 anni, su quel dispositivo non puoi accedere né giocare online, e un account già collegato viene scollegato. Resta nella memoria dell'app finché l'app si chiude: non la conserviamo, non la mandiamo al nostro server né a nessun altro e non la usiamo per altro. Altrove, e sul web, l'app non la chiede.

## Terze parti

- **Resend** consegna le nostre email di verifica e di reimpostazione della password. Il tuo indirizzo e il contenuto di quel messaggio passano da Resend per poter essere inviati. Consegna anche l'email che avvisa i nostri amministratori che c'è una segnalazione da leggere, senza nominare nessuno. Resend non riceve altro su di te.
- **Apple** conferma chi sei quando accedi con Apple, quindi sa che usi il gioco. Le rimandiamo solo i codici e i token che ci ha dato. Consegna la posta a un indirizzo che nasconde il tuo.
- **Expo** consegna le notifiche push. Il tuo token push e il testo della notifica passano dal servizio push di Expo, che li affida al servizio push di Apple su iPhone o a Firebase Cloud Messaging di Google su Android per raggiungere il tuo dispositivo. Nessuno di loro riceve indirizzo email, password o dati di gioco. Expo consegna anche gli aggiornamenti dell'app e riceve quanto elencato sopra in Aggiornamenti dell'app. Svolge entrambi i compiti per conto nostro, come descrive [la sua informativa sulla privacy](https://expo.dev/privacy).
- **Il servizio push del tuo browser** (Google, Mozilla, Apple o Microsoft, secondo il browser che usi) consegna le notifiche al gioco web. Riceve ognuna cifrata, quindi non può leggerla, e vede quando ne viene inviata una e a quale iscrizione.
- **Game Center di Apple**, su un iPhone o iPad che vi ha effettuato l'accesso, riceve il tuo punteggio quando non è più provvisorio e gli obiettivi che hai sbloccato, e li mostra con il tuo nome di Game Center secondo le impostazioni che hai scelto lì. Non riceve altro da noi, e la tua identità di Game Center non arriva mai al nostro server. Su quel dispositivo li manda solo il primo account Murlan che ha avuto qualcosa da mandare, e l'app lo ricorda lì. Apple conserva ciò che è stato mandato secondo la propria informativa: eliminare il tuo account Murlan non lo cancella.
- **Cloudflare** trasporta, per conto nostro, il traffico tra te e il nostro server. Vede il tuo indirizzo IP e tutto ciò che passa, compresa la password quando accedi.
- **Una società di archiviazione nell'UE**, diversa dal nostro fornitore di hosting, conserva copie cifrate delle copie di sicurezza del database. Non ha la chiave per leggerle.
- **Il nostro fornitore di hosting** fa funzionare il server e conserva il database e i log descritti sopra.

Non mostriamo pubblicità e non offriamo gioco con denaro reale, quindi nulla di ciò che è descritto qui è raccolto per l'una o per l'altro: nell'app non esistono.

## I tuoi dati, il tuo controllo

Puoi eliminare il tuo account in qualsiasi momento dalle Impostazioni, nell'app o nel gioco web, oppure chiederlo a noi per email: [come eliminare l'account](https://murlanroyale.com/it/delete-account/) spiega i passaggi. L'eliminazione è definitiva e immediata, senza periodo di recupero: account, amici, inviti, posto in qualsiasi stanza, ogni stanza che ospiti con la smazzata che vi si gioca, storico, statistiche, punteggi, obiettivi, i blocchi fatti da te e quelli contro di te, le segnalazioni di giocatori fatte da te, i rapporti di errore e di problemi, i token push e le iscrizioni dei browser, i codici email in sospeso e le sessioni sono cancellati in un solo passaggio. Se hai effettuato l'accesso con Apple, chiediamo anche ad Apple di sciogliere il collegamento. Il numero del tuo account viene tolto anche dallo storico degli altri giocatori, dove il tuo posto resta senza nome, e da ogni segnalazione che un altro giocatore ha fatto su di te, che mantiene il nome utente contro cui era rivolta fino alla fine dei suoi 90 giorni. Fanno eccezione i log del server, nella misura limitata descritta sopra, e le copie di sicurezza del database: un account eliminato resta nelle copie fatte prima dell'eliminazione finché ciascuna non viene cancellata, 14 giorni dopo essere stata fatta; la copia più recente viene sempre tenuta, per quanto vecchia.

Una cosa è resa anonima anziché cancellata. Un replay appartiene a tutti quelli che hanno giocato quella smazzata, quindi cancellare il tuo toglierebbe anche la copia degli altri. Dal replay vengono invece cancellati l'id del tuo account e il tuo nome (gli altri vedono un posto senza nome) e le giocate restano finché il replay scade, 14 giorni dopo la smazzata. Un replay senza più giocatori viene cancellato del tutto.

I conteggi d'uso e il registro degli errori del server non sono rimossi eliminando l'account, perché nessuno dei due dice di quale account si trattasse.

Puoi scaricare una copia dei tuoi dati in qualsiasi momento, dopo aver effettuato l'accesso, da Impostazioni → "Scarica i miei dati": un file con i dati dell'account (anche se Apple è collegato, ma mai la password né il token di Apple), amici e inviti, le stanze che ospiti e i tuoi posti, statistiche, punteggi, obiettivi, storico, i replay delle smazzate che hai giocato, token push e iscrizioni dei browser, rapporti di errore e di problemi, i giocatori che hai bloccato e le segnalazioni che hai fatto. Sul telefono l'app apre il file nel browser con un link che funziona una sola volta e per cinque minuti. Gli altri giocatori vi compaiono solo con il nome utente. Sono esclusi i codici email in sospeso e i link di download: di ciascuno è conservato solo un hash, da cui non si può risalire al codice. È escluso anche un blocco o una segnalazione che un altro giocatore ha fatto contro di te: è suo, e consegnartelo ti direbbe chi ti ha bloccato o segnalato. Se non riesci ad accedere, perché il tuo account è sospeso o per qualsiasi altro motivo, scrivici all'indirizzo qui sotto: ti manderemo la stessa copia o elimineremo l'account.

## Perché possiamo usarli

Questa informativa segue la legge federale svizzera sulla protezione dei dati. Per chi si trova nello Spazio economico europeo, nel Regno Unito e in luoghi con leggi simili, le basi giuridiche sono:

- **Fornire il gioco che hai chiesto** (esecuzione di un contratto): account, conferma dell'email e reimpostazione della password, partite in corso, amici, storico, punteggi e obiettivi.
- **Il tuo consenso:** le notifiche push. Puoi revocarlo in qualsiasi momento nelle impostazioni del dispositivo o del browser.
- **Il nostro legittimo interesse a un servizio che funzioni e non sia abusato:** rapporti di errore e di problemi, aggiornamenti dell'app, conteggi d'uso, registro degli errori del server, log del server, limiti di frequenza, blocchi, segnalazioni di giocatori e copie di sicurezza.

Puoi chiedere di vedere, correggere, cancellare o ricevere una copia dei tuoi dati, limitarne l'uso o opporti, e revocare il consenso. Eliminare l'account e scaricare i dati si fa dalle Impostazioni; per tutto il resto scrivi all'indirizzo qui sotto. Puoi anche presentare un reclamo all'autorità per la protezione dei dati del luogo in cui vivi o, in Svizzera, all'Incaricato federale della protezione dei dati e della trasparenza.

## Dove vanno i tuoi dati

Resend, Expo e Cloudflare sono società degli Stati Uniti, quindi i dati indicati in Terze parti sono trattati lì, e il nostro fornitore di hosting può trattare dati fuori dal tuo Paese. Dove la legge chiede una garanzia per un trasferimento di questo tipo, essa si basa sulle clausole contrattuali tipo della Commissione europea o su una decisione di adeguatezza equivalente.

## Minori

Il gioco in sé è adatto a tutte le età, ma il servizio online non è rivolto ai bambini. Per creare un account devi avere almeno 13 anni, o di più dove la legge del tuo Paese lo richiede. Se Apple o Google comunica all'app che hai meno di 13 anni, l'app non ti fa accedere. Un genitore o tutore può far giocare un bambino più piccolo con il proprio account e sul proprio dispositivo, seguendolo: non inserire il nome o altri dati del bambino. Per giocare offline non serve un account. Se credi che un bambino sotto quell'età abbia creato un account, scrivici e lo elimineremo.

## Modifiche a questa informativa

Se questa informativa cambia, il nuovo testo viene pubblicato in questa pagina e la data in alto cambia con esso.

## Riepilogo della conservazione

| Dati | Conservati per |
|---|---|
| Account, amici, storico, punteggi, statistiche, obiettivi | Finché elimini il tuo account |
| Smazzata in corso | Fino alla fine della partita e comunque 24 ore |
| Stanza e tuo posto | Eliminati quando la stanza ha più di 24 ore |
| Messaggi di gioco passati tra i nostri server | Solo mentre il servizio gira su più di un server: se ne tengono circa i 24.000 più recenti per server, i più vecchi cadono quando ne arrivano di nuovi; tutti sono cancellati entro 2 minuti dallo spegnimento di quel server |
| Replay | 14 giorni dopo la smazzata |
| Rapporti di errore e di problemi | 90 giorni, o finché elimini il tuo account |
| Numero di installazione per gli aggiornamenti | Sul tuo dispositivo, finché elimini l'app; Expo conserva ciò che riceve per il tempo indicato nella sua informativa |
| Fascia di età comunicata da Apple o Google | Nella memoria dell'app, finché l'app si chiude |
| Conteggi d'uso | 90 giorni. Solo totali, non collegati a un account |
| Registro degli errori del server | 30 giorni dopo l'ultima volta che l'errore si è verificato. Non collegato a un account |
| Blocchi | Finché il blocco è tolto o uno dei due account è eliminato |
| Segnalazioni di giocatori | 90 giorni, o finché l'account che ha fatto la segnalazione è eliminato; una segnalazione su un account eliminato nel frattempo resta i suoi 90 giorni |
| Conteggi dei limiti di frequenza | Ognuno è tenuto due volte, per indirizzo IP, indirizzo email, nome utente, account o una coppia di questi: nell'archivio condiviso dai nostri server fino alla fine della finestra, al massimo 24 ore, sotto un hash con chiave di quel valore e mai il valore stesso; e nella memoria di quel server, fino al doppio della finestra, al massimo 48 ore, sotto il valore stesso |
| Codici di conferma dell'email e di reimpostazione della password | Fino alla scadenza, pochi minuti dopo l'invio |
| Copie di sicurezza del database | 14 giorni dopo che ciascuna è stata fatta, tranne la più recente, che viene sempre tenuta; fino ad allora comprendono gli account eliminati |
| Token push | Finché esci, registri un sesto dispositivo (teniamo i cinque più recenti), dai il dispositivo a qualcuno che vi accede, elimini l'account, o una notifica successiva trova che il dispositivo non c'è più |
| Iscrizione push del browser | Finché esci, iscrivi un sesto browser (teniamo i cinque più recenti), in quel browser accede qualcun altro, elimini l'account, o una notifica successiva trova che l'iscrizione non c'è più |
| Cookie di sessione | 30 giorni, o finché esci o elimini l'account. Cambiare la password chiude le altre sessioni; reimpostarla le chiude tutte |
| Log del server: la riga scritta per ogni richiesta | Nulla vi ti identifica: nessun indirizzo IP, nessuna intestazione, nessuna query e nessun id dall'indirizzo, che è scritto solo quando corrisponde a uno dei nostri percorsi e solo nella forma generale di quel percorso; quando non corrisponde a nessuno, una di quattro parole fisse nostre che dice quale parte del servizio è stata chiesta |
| Log del server: tutte le altre righe (messaggi di gioco rifiutati, azioni sull'account) | I termini del nostro fornitore di hosting; non rimosse dall'eliminazione dell'account. Riportano il numero del tuo account, e il nome utente quando l'azione lo riguardava: nessun indirizzo email e nessun rapporto di errore |

## Contatti

Domande su questa informativa, o richiesta di una copia dei tuoi dati:
**[support@murlanroyale.com](mailto:support@murlanroyale.com)**
