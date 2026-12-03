-- ============================================================
-- NOME DEGLI UTENTI (dic 2026, v8.9.x)
-- Aggiunge la colonna "nome" a user_roles (es. "Mario Rossi").
-- Serve per il saluto "Buongiorno, Mario" e per il menu utente in alto.
-- L'admin lo scrive in Gestione Utenti (Nuovo utente / Modifica),
-- con gli stessi permessi gia' usati per le iniziali: nessuna regola nuova.
-- Si puo' eseguire piu' volte senza problemi.
-- Supabase > SQL Editor > incolla > Run
-- ============================================================
alter table public.user_roles add column if not exists nome text;
