# Security Policy

## Segnalare una vulnerabilità

Non aprire issue pubbliche per vulnerabilità di sicurezza.
Contatta privatamente il manutentore (Daniele Maraschi) e descrivi:

- componente interessato;
- passi per riprodurre il problema;
- eventuale prova del concetto (senza dati sensibili).

## Regole di sicurezza del progetto

- **Nessun segreto nel repository**: `.env`, chiavi SSH, API key, token non vanno mai committati.
- `.env` e file di segreti devono avere permessi `600` sulla macchina server.
- Le porte dei servizi non vanno esposte su `0.0.0.0`: solo `127.0.0.1` o IP tailnet.
- Nel dubbio, ruota la credenziale compromessa prima di ogni altra azione.

## Versioni supportate

Solo l'ultima release (`main`) riceve aggiornamenti di sicurezza.
