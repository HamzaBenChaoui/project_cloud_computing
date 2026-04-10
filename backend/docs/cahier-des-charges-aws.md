# Cahier des charges — Partie AWS (Scalabilité, Autoscaling, Haute Disponibilité, SRE)

Date : 2026-04-09  
Projet (fonctionnel) : application “CollabRoom” (rooms multi-utilisateurs + chat + upload PDF + traitement async + assistant IA/RAG par room)  
Périmètre de ce document : **infrastructure AWS + exigences SRE** (pas la spécification détaillée frontend).

---

## 1) Objectif
Mettre en place sur AWS une plateforme **scalable**, **hautement disponible** et **observable**, capable de supporter une montée en charge (plusieurs utilisateurs/rooms simultanément), tout en restant fonctionnelle en cas de panne d’instance.

Objectifs pédagogiques couverts :
- Load balancing (répartition du trafic)
- Scaling horizontal (services stateless)
- Autoscaling (selon CPU/RPS/latence/queue)
- Haute disponibilité (multi-AZ, tolérance panne)
- SRE (health checks, métriques, alertes, tests de charge, runbook)

---

## 2) Hypothèses & contraintes
- **Minimum 2 instances** du service API obligatoires.
- L’application est déployée sur AWS (compte du groupe) dans **une région** (ex: `eu-west-3`).
- Architecture **stateless** côté API (sessions/JWT, état temps réel via Redis/SNS/SQS ou pub/sub).
- Le pipeline PDF est **asynchrone** (file/queue + workers séparés).
- Les PDFs sont stockés sur **S3** (URLs signées).
- Base de données **PostgreSQL managée**.

---

## 3) Architecture AWS cible (minimum + scalable)

### 3.1 Composants AWS imposés/recommandés
**Réseau & sécurité**
- VPC dédié
- **2 AZ minimum**
- Subnets publics : ALB (+ éventuellement NAT Gateway si besoin)
- Subnets privés : services applicatifs, Redis, RDS
- Security Groups stricts (ALB → API, API → Redis/RDS/S3 via endpoints)

**Entrée trafic**
- **Application Load Balancer (ALB)**
- Terminaison TLS (ACM)
- Health check HTTP (`/health`, `/ready`)

**Compute (API & Workers)**
- Recommandé : **ECS Fargate** (simple à opérer, auto-recovery natif)
  - Service `api` (REST + WebSocket/SSE)
  - Service `worker` (traitement PDF, embeddings/index)
- Alternative acceptable : EC2 + Auto Scaling Group (plus “infra”, plus de maintenance)

**Données**
- **Amazon RDS PostgreSQL Multi-AZ**
- **Amazon ElastiCache for Redis** (sessions/blacklist tokens, rate limit, cache, pub/sub realtime)
- **Amazon S3** (stockage PDFs + versions)

**Asynchrone**
- **Amazon SQS** (queue de jobs “PDF reçu → traiter”) + DLQ

**Observabilité (SRE)**
- Amazon CloudWatch Logs (logs structurés)
- CloudWatch Metrics + Alarms (p95, 5xx, CPU, queue depth)
- CloudWatch Dashboard (vue démo)

**Gestion secrets & config**
- AWS Secrets Manager (DB URL, redis, clés JWT)
- SSM Parameter Store (variables non sensibles)

**Protection minimale**
- AWS WAF (optionnel mais recommandé) pour rate-limit L7 / IP reputation

### 3.2 Schéma logique (texte)
1. Client → ALB (HTTPS)
2. ALB → ECS Service `api` (multi-tasks, multi-AZ)
3. `api` ↔ Redis (rate limit, sessions, pub/sub)
4. `api` ↔ RDS PostgreSQL (users/rooms/messages/docs)
5. Upload PDF : client → S3 via URL signée (générée par `api`)
6. `api` → SQS (job PDF)
7. ECS Service `worker` consomme SQS, écrit résultats en DB (et/ou stockage)

---

## 4) Exigences non-fonctionnelles (SRE)

### 4.1 Disponibilité & tolérance aux pannes
- Le service doit rester fonctionnel si **1 task/instance API** tombe (ALB reroute automatiquement).
- Déploiement **multi-AZ** pour :
  - ECS services (répartition sur 2 AZ)
  - RDS (Multi-AZ)
  - Redis (mode cluster ou réplication Multi-AZ selon offre)
- Stratégie de redémarrage automatique :
  - ECS : `desiredCount >= 2` pour `api`
  - Health checks ALB + container health checks

### 4.2 Scalabilité
- **Scaling horizontal** du service `api` (stateless).
- `worker` scale selon **queue depth SQS** (et CPU).

### 4.3 Performance (cibles indicatives pour la démo)
- p95 REST (hors IA) : ≤ 800 ms sous charge démo
- Taux d’erreur 5xx : < 1%
- Upload PDF : via S3 presigned URL, ne doit pas saturer l’API

### 4.4 Observabilité
Logs structurés (JSON recommandé) contenant au minimum :
- `request_id`, `user_id`, `room_id`, `path`, `status`, `latency_ms`

Métriques minimales :
- ALB : `RequestCount`, `TargetResponseTime`, `HTTPCode_Target_5XX_Count`
- ECS : CPU/Memory Utilization
- SQS : `ApproximateNumberOfMessagesVisible` (queue length)
- Redis : connexions, latence (si métriques disponibles)
- DB : connexions, CPU/FreeStorageSpace

Alerting (CloudWatch Alarms) :
- p95 (ou TargetResponseTime) > seuil pendant N minutes
- 5xx > seuil
- queue length > seuil

---

## 5) Exigences fonctionnelles côté infra (mapping)

### 5.1 Auth & multi-user
- L’API doit être déployée derrière ALB.
- Gestion tokens (JWT) :
  - Clés en Secrets Manager
  - Possibilité de blacklist/refresh : Redis

### 5.2 Rooms + chat realtime
- Realtime via WebSocket ou SSE.
- Contraintes LB :
  - Option A (simple) : Sticky sessions ALB pour WebSocket
  - Option B (recommandée) : stateless realtime avec Redis pub/sub (permet scale horizontal sans sticky)

### 5.3 PDF upload & stockage
- Upload vers S3 avec **URLs signées** (S3 presigned PUT/GET).
- Métadonnées en PostgreSQL (nom, taille, owner, room_id, status traitement).

### 5.4 Pipeline async PDF
- À la réception : création d’un job SQS.
- Worker :
  - récupère PDF (S3)
  - extrait texte
  - découpe en chunks
  - calcule embeddings
  - indexation (au choix)

Indexation (choisir 1) :
- Option 1 (recommandée pour simplicité) : PostgreSQL + `pgvector`
- Option 2 : service vectoriel dédié (à éviter si scope/temps limités)

Isolation mémoire IA :
- Les requêtes RAG doivent filtrer strictement par `room_id`.

---

## 6) Politique d’autoscaling (exigence de démo)

### 6.1 Service `api` (ECS)
Minimum : 2 tasks (obligatoire)
- Scale out si :
  - CPU > 60% pendant 2–3 min **ou**
  - ALB `RequestCountPerTarget` > seuil **ou**
  - `TargetResponseTime` (p95 proxy) > seuil
- Scale in avec cooldown pour éviter le flapping.

### 6.2 Service `worker` (ECS)
Minimum : 1 task
- Scale out si :
  - SQS `ApproximateNumberOfMessagesVisible` > X
  - et/ou CPU > 60%
- DLQ configurée (messages en échec > N tentatives).

---

## 7) Sécurité (minimum attendu)
- IAM en **least privilege** (task role ECS distinct pour `api` et `worker`).
- Chiffrement :
  - TLS (ACM) côté ALB
  - S3 SSE (par défaut)
  - RDS encryption at rest
- Pas de secrets dans le code : Secrets Manager/SSM.
- CORS configuré pour le frontend.
- Rate limiting :
  - Redis (application-level) **et/ou** WAF (IP rate-based rule)

---

## 8) Déploiement & exploitation

### 8.1 CI/CD (simple)
- Build images Docker → push sur ECR
- Déploiement ECS (rolling update)

### 8.2 Environnements
- `dev` (optionnel) + `prod` (démo)
- Variables d’environnement gérées via SSM/Secrets.

### 8.3 Runbook (démo SRE)
Le rapport devra inclure un mini-runbook :
- Comment lancer un test de charge (k6)
- Comment observer le scale-out (CloudWatch/ECS)
- Comment simuler une panne (stop task ECS)
- Comment vérifier continuité (latence + erreurs)

---

## 9) Scénarios de validation (acceptance criteria)

### 9.1 Démo scalabilité
- Lancer k6 : création/join rooms + envoi messages + requêtes REST.
- Preuve attendue :
  - augmentation du nombre de tasks `api`
  - latence reste sous le seuil défini

### 9.2 Démo tolérance aux pannes
- Pendant la charge, forcer l’arrêt d’une task `api`.
- Preuve attendue :
  - ALB reroute
  - service reste disponible
  - erreurs transitoires limitées

### 9.3 Démo pipeline async
- Uploader un PDF et vérifier :
  - job dans SQS
  - worker consomme
  - statut en DB passe à “indexed/ready”

---

## 10) Livrables attendus pour la partie AWS
- Diagramme d’architecture (texte/mermaid accepté)
- Justification des choix (ECS vs EC2, RDS, Redis, SQS, S3)
- Screenshots (ou métriques) prouvant :
  - Multi-instances + ALB
  - Autoscaling déclenché
  - Monitoring (dashboard/alarms)
  - Résilience lors d’une panne

---

## 11) Décisions à figer (checklist)
- Choix compute : ECS Fargate (recommandé) ou EC2 ASG
- Choix index vectoriel : `pgvector` ou autre
- Choix realtime : sticky sessions ou Redis pub/sub
- Choix rate limit : app-level Redis et/ou WAF

---

## 12) Hors périmètre (pour éviter le scope creep)
- Multi-région (non requis)
- Observabilité avancée (OpenTelemetry/X-Ray) si temps limité
- Optimisation coûts fine

