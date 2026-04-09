# CollabRoom — Application Flask (MySQL) 

MVP pour le projet Cloud Computing (scalabilité, load balancing, tolérance aux pannes).

## Point important (obligatoire)

Avant de lancer l’application, vous devez avoir un serveur MySQL/MariaDB **en cours d’exécution** et **créer la base de données** nommée **`cloud`**.

Exemple (MySQL) :

```sql
CREATE DATABASE cloud CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

Sur Windows, vous pouvez utiliser XAMPP (MySQL) ou MariaDB.

## Prérequis

- Python 3.10+
- MySQL ou MariaDB (local)

## Configuration base de données

Par défaut :

- host: `localhost`
- database: `cloud`
- user: `root`
- password: vide

Vous pouvez surcharger via variables d’environnement (voir `.env.example`).

### Cas fréquent (erreur 1045)

Si vous voyez : `Access denied for user 'root'@'localhost' (using password: NO)`

Alors votre MySQL a un mot de passe root. Créez un fichier `.env` et mettez :

```bash
DB_PASSWORD=votre_mot_de_passe_root
```

## Installation

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

Si `python -m venv .venv` se bloque sur `ensurepip` (Windows) :

```bash
python -m venv .venv --without-pip
.venv\Scripts\python.exe -m ensurepip --upgrade
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Optionnel : créer `.env` à partir de l’exemple :

```bash
copy .env.example .env
```

## Lancer l’application

Important : lancez avec l’interpréteur du venv.

```bash
.\.venv\Scripts\python.exe app.py
```

Ou via scripts Windows :

- PowerShell : `./run.ps1`
- CMD : `run.cmd`

Ouvrir : `http://127.0.0.1:5000`

## Notes

- Les tables sont créées automatiquement au démarrage (`db.create_all()`).
- Upload de documents : stockage local dans `uploads/` (en cloud : S3 + URLs signées).
- Chat : polling REST (simple). En cloud : WebSocket + Redis Pub/Sub.
