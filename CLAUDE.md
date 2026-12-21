# Brain: istruzioni per chi lavora sul codice

- Progetto di Federico Negrini: assistente personale FIM (nome provvisorio, il repository si chiama `brain`).
- Interfaccia in italiano. L'assistente chiama l'utente "Capo" e gli dà del tu; tono ironico e sarcastico ma rispettoso.
- Pubblicazione su Vercel: pagina statica in `public/`, funzioni serverless in `api/`. Nessun passaggio di build.
- Le chiavi (ElevenLabs, Microsoft, HubSpot, Supabase) stanno solo nelle variabili d'ambiente di Vercel, mai nel codice né nei commit.
- Voce: agente ElevenLabs `agent_8101mac6vnccebhvjjycv33efm8c`, voce Matteo (`x3ahg1G07UwsY7z9siqh`). La pagina apre la conversazione con un signed URL chiesto ad `api/sessione.js`.
- Obiettivo futuro: software commercializzabile. Tenere i dati personali e il carattere separati dal codice e prevedere un proprietario per ogni dato.
