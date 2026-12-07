---
name: changelog-digest
description: Use once a month (first days of the next month), or when asked to "scrivere le novità", to write the user-facing digest (NOVITA.md and NEWS.md) of a FlyLabs app from the releases in its CHANGELOG since the last digest.
---

# Riepilogo delle novità (Playbook 4.6 e 4.7)

Le persone che usano un'app FlyLabs leggono un riepilogo al mese, non una voce per versione. Il CHANGELOG resta la fonte completa; il riepilogo dice in parole semplici cosa possono fare di nuovo.

## Quando
- una volta al mese, nei primi giorni del mese dopo, se nel mese è uscita almeno una versione con voci per gli utenti;
- a metà mese solo per una novità grossa che le persone devono scoprire subito (una pagina nuova, un cambio di prezzo o di regole);
- mai per versioni solo tecniche: aspettano il riepilogo successivo.

## Passi
1. In `NOVITA.md` leggi la riga `Versioni:` del riepilogo più recente. Il nuovo parte dalla versione dopo e arriva all'ultima rilasciata (mai `[Unreleased]`).
2. Leggi in `CHANGELOG.it.md` le voci senza `[tecnico]` di quelle versioni. Raggruppa quelle che parlano della stessa cosa (cinque ritocchi alla Panoramica sono una voce sola).
3. Scegli da 1 a 3 voci **In evidenza**: quelle che cambiano il lavoro di tutti i giorni o che una persona vorrebbe provare subito. Poi fino a 6 voci **Anche**. Il resto va in **Correzioni** (al massimo 6, le piccole raggruppate in una riga) oppure resta solo nel CHANGELOG.
4. Scrivi ogni voce così: emoji, **titolo che dice il vantaggio** (al massimo 8 parole), una frase (al massimo 20 parole) in seconda persona, presente, su cosa vede o può fare la persona.
4b. Per chi è la voce? Se serve solo a chi gestisce il gruppo (admin e referenti: Cassa, cicli, catalogo, distinta, impostazioni, guida admin), scrivi `[admin]` all'inizio della riga, prima dell'emoji: `- [admin] 📦 **Registro dei ritiri.** ...`. I soci non la vedono, gli admin la vedono con l'etichetta Admin. Se tocca anche i soci (un avviso che ricevono, una cosa che vedono quando ordinano), lasciala senza tag e scrivila dal loro lato. Ogni riepilogo deve avere almeno una voce per i soci, se no aspetta il mese dopo.
5. Togli ogni parola interna: nomi di moduli, del kit, di servizi, tabelle, migrazioni, sigle, articoli dei termini. Se una voce non si può dire senza, è tecnica e non va nel riepilogo.
6. Titolo del riepilogo leggibile ("Novembre 2026"), data di pubblicazione tra parentesi quadre, una tagline in corsivo che dice il filo conduttore.
7. Scrivi la stessa cosa in `NEWS.md` (inglese), con le stesse voci nello stesso ordine e gli stessi tag `[admin]`.
8. Lancia il test `lib/news.test.ts`: controlla limiti, parole interne e parità delle lingue.
9. Nella PR metti il riepilogo e l'elenco delle voci lasciate fuori, così Federico vede le scelte.

## Prima e dopo
Prima: "Panoramica: il tasso di risposta è con risposta diviso (con risposta + da rispondere), cioè le recensioni con sole stelle non contano, e lo dice."
Dopo: "Il tasso di risposta conta solo le recensioni con un testo da rispondere."

Prima: "Aggiungere prodotti all'ordine di un socio non lo sostituisce più: scegliendo un socio che aveva già ordinato si caricava un ordine vuoto..."
Dopo: "🛒 **Ordini per conto dei soci.** Aggiungi prodotti senza perdere quelli che il socio aveva già scelto."

Esempio completo: `registry/changelog/examples/NOVITA.md` del kit.
