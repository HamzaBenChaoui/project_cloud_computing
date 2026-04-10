# 🐳 Dockerization du projet CollabRoom

Ce guide explique comment lancer tout le projet (Frontend, Backend, Base de données) en utilisant Docker.

## Prérequis
- [Docker](https://docs.docker.com/get-docker/)
- [Docker Compose](https://docs.docker.com/compose/install/)

## Structure du Docker
- **Frontend** : React (Build) servi par Nginx sur le port `80`.
- **Backend** : Flask servi par Gunicorn sur le port `5000`.
- **Database** : PostgreSQL sur le port `5432`.

## Lancement rapide

1. **Cloner le projet** (si ce n'est pas déjà fait).
2. **Créer un fichier `.env`** à la racine du projet (optionnel, sinon les valeurs par défaut seront utilisées) :
   ```env
   GROQ_API_KEY=votre_cle_ici
   ```
3. **Lancer les conteneurs** :
   ```bash
   docker-compose up --build
   ```
4. **Accéder à l'application** :
   - Frontend : [http://localhost](http://localhost)
   - Backend API : [http://localhost/api/health](http://localhost/api/health)

## Configuration pour AWS (Cloud)

Pour la partie **Scalabilité** et **Haute Disponibilité** de ton cahier des charges :

1. **Base de données** : Le `docker-compose` utilise un conteneur Postgres. Sur AWS, tu devras utiliser **Amazon RDS (PostgreSQL)**. Change simplement les variables `DB_HOST`, `DB_USER`, `DB_PASSWORD` dans ton environnement Cloud.
2. **Stockage (S3)** : Actuellement, les fichiers sont stockés dans un volume local. Pour AWS, tu peux activer S3 en ajoutant ces variables d'environnement :
   ```env
   STORAGE_TYPE=s3
   S3_BUCKET=nom-de-ton-bucket
   AWS_ACCESS_KEY_ID=...
   AWS_SECRET_ACCESS_KEY=...
   AWS_REGION=eu-west-3
   ```
3. **Load Balancer** : Le `docker-compose` simule l'accès via le port 80. Sur AWS, utilise un **ALB** qui pointe vers tes instances ECS/EC2.

## Commandes utiles
- Arrêter les conteneurs : `docker-compose down`
- Voir les logs : `docker-compose logs -f`
- Réinitialiser la base de données : `docker-compose down -v` (attention, supprime les données)
