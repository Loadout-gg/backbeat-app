# Decision record: Alberto's Telegram decisions of 2026-12-05 (six open items)

Status: CANDIDATE_PREPARATION_APPROVED for the items below. Apply, activation of new access, merge of reserved PRs and release are NOT approved here.

Decision owner: Alberto (`DerekLoadout`). Channel: Telegram, his reply of 2026-12-05 (evening, Europe/Rome) to the six-point message sent from Simone's account at 14:56. Authority for the channel: `AGENTS.md` "Alberto's decisions on Telegram" (#58/#60).

How it reached the repository: Simone pasted the full text into the agent session at 19:42 and sent a phone screenshot of the Telegram chat at 19:52. The screenshot shows points 1, 2 and the start of 3, word for word as pasted; points 3 (rest) to 6 and the closing paragraphs are recorded from the pasted text only. The agent could not read the desktop Telegram window at that time. No screenshot is stored in the repository. If this text and Alberto's message differ, his message wins. Recorded by Claude Code on Simone's instruction; a recording is not an approval.

## Alberto's text (verbatim, Italian)

> Ciao Simone, andiamo avanti così:
>
> 1. #54: ok alla 011 con SHA-256 e84a352f70aee4e03902178cc3215e558db31afa4e44927eb39c4151121e5e36 sul target staging hupkygptbvnzrihrlcxv. L’apply resta nostro; il preflight è già passato. Prima del merge vanno chiusi allineamento e controlli sul candidato corrente.
>
> 2. #53: ok ad A + E1 per la fase 1, con tabelle dedicate e regole nel database. Seguiamo il tuo PDR e le risposte che hai aggiunto alla PR. Restiamo su generazione e stampa dal browser, senza introdurre ora invio email, firma integrata o PDF salvati nello Storage.
>
> 3. #55: ok ad A1 + B3 + C1. I campi aggiuntivi vanno bene; per la logistica va bene il link con scadenza e revoca, sapendo che può essere inoltrato. Per i dati del documento partiamo dal PDF generato da un membro, scegliendo a ogni invio fra tipo, intestatario e numero. Niente scansioni né dati del documento nei link condivisibili. L’eventuale accesso dal portale autenticato lo affrontiamo nella fase relativa. La stampa di base già approvata per staging non si riapre.
>
> 4. #56: ok alle opzioni A: account promoter separato dai membri dell’agenzia e Storage privato secondo il modello dei documenti di viaggio. Partiamo dalle ricevute lato agenzia, poi procediamo con le fasi del portale. Per D3-A manteniamo data del pagamento e storico: il pagamento senza ricevuta valida rientra nel dovuto, ma deve restare esplicito che la data è stata registrata e manca la ricevuta, come nel pacchetto.
>
> 5. #49: ok ai 30 giorni del PDR per promoter, booking ed eventi autonomi ammessi al cestino, mantenendo i blocchi su conclusi, eventi da booking e record con pagamenti. Lasciamo cadere la precedente proposta di 90 giorni. I 12 mesi dei documenti di viaggio restano separati.
>
> 6. F6: sì, prepara la migrazione additiva per contatto secondario, line-up, tipo evento e pubblico atteso. Coordina i campi con la #55 per non duplicarli; capienza e pubblico atteso restano due cose diverse.
>
> Allinea anche le condizioni hotel e trasporto a terra fra #53 e #56 ai valori che hai indicato: promoter, artist, not_needed.
>
> Puoi proseguire con i candidati e le PR verso staging. Gli apply e l’attivazione dei nuovi accessi restano nostri. Le durate di conservazione ancora aperte vanno esplicitate nei candidati, senza ereditare automaticamente quelle di altre funzioni.

## Summary (the text above is the authority)

| # | Item | Decided | Stays with Alberto |
|---|---|---|---|
| 1 | #54 referente | Migration 011 bytes (SHA-256 above) and staging target approved | Apply of 011; clearance to merge after alignment and current-head checks |
| 2 | #53 contracts | A + E1 for phase 1, dedicated tables, rules in the database, browser generation and print only | Apply; email sending, integrated signature and stored PDFs are not in scope |
| 3 | #55 travel sheet | A1 (fields) + B3 (link with expiry and revocation) + C1 (document data only on a member-generated PDF, chosen per send among type, holder, number) | Apply; activation of the link; no scans or document data on shareable links |
| 4 | #56 promoter portal | Options A; start from agency-side receipts; D3-A keeps payment date and history | Apply, Storage, promoter accounts, activation |
| 5 | #49 trash | 30 days (PDR) for promoters, bookings and standalone events; blocks on completed, booking events and records with payments stay; 90-day proposal dropped; 12 months for travel documents stay separate | Apply |
| 6 | F6 | Prepare the additive migration; coordinate with #55; capacity and expected audience are different facts | Apply |

Cross-cutting: hotel and ground-transport conditions in #53 and #56 use `promoter` / `artist` / `not_needed`. Every candidate states its open retention durations explicitly and inherits none from another feature.

## Not authorized by this decision

Applying any migration or SQL; activating new or expanded access (links, promoter accounts, Storage); merging reserved PRs without Alberto's clearance of the exact candidate and rollout order; any `main` or production step.
