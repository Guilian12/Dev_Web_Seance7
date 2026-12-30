# Cyclo'Fix - comptes clients

Application serveur Node.js/Express avec pages EJS. Les mots de passe sont hachés avec bcrypt. Les sessions durent deux heures et sont conservées dans PostgreSQL. À défaut de PostgreSQL disponible, le serveur utilise une mémoire temporaire pour les essais.

## Prérequis

- Node.js 20 ou plus récent
- npm
- PostgreSQL 14 ou plus récent

## Installation

```powershell
cd squelette
npm install
Copy-Item .env.example .env
```

Créez une base PostgreSQL puis adaptez `.env` :

```env
PORT=3000
DATABASE_URL=postgresql://cyclofix:cyclofix@localhost:5432/cyclofix
SESSION_SECRET=valeur-cle-alphanum-longue-secrete
KARIM_API_KEY=valeur-cle-alphanum-api-secrete
```

SESSION_SECRET n'est pas utilisé pour signer les mots de passe ou les cookies : les jetons de session sont des valeurs aléatoires de 32 octets, eux aussi conservés en base. La variable est réservée à une évolution future. KARIM_API_KEY est obligatoire pour l'outil de récupération.

Créez la base et les tables :

```powershell
npm run init-db
npm run seed
npm start
```

Sur Windows, PostgreSQL peut être installé via l'installeur officiel. Exemple de création en SQL :

```sql
CREATE USER cyclofix WITH PASSWORD 'cyclofix';
CREATE DATABASE cyclofix OWNER cyclofix;
```

## Comptes d'essai

| Email | Mot de passe |
|---|---|
| paul.martin@example.fr | CycloFix2026 |
| nora@example.fr | Atelier2026 |

## Routes principales

- `/` : accueil
- `/inscription` : création de compte
- `/connexion` : connexion
- `/espace` : informations du compte
- `/mot-de-passe` : changement de mot de passe
- `/mot-de-passe-oublie` : demande de code
- `/mot-de-passe-oublie/reinitialiser` : saisie du code
- `/deconnexion` : déconnexion
- `/api-docs` : documentation Swagger

Aliases `/register`, `/login`, `/account`, `/forgot-password` également disponibles.

## Outil Karim

L'endpoint suivant exige `x-api-key` ou `Authorization: Bearer <clé>` :

```text
GET /api/reset-codes?email=paul.martin@example.fr
```

Il renvoie le code actuel, uniquement lorsqu'il est valide, et sa date de fin. Swagger permet aussi de tester cette clé depuis `/api-docs`.

## Choix simples ajoutés

- Email normalisé en minuscules.
- Session limitée à deux heures via un cookie HttpOnly.
- Les mots de passe nécessitent au moins dix caractères et un chiffre.
- Les réinitialisations expirent après quinze minutes et sont invalidées après utilisation ou redemande.
- Aucun email n'est envoyé : Karim communique le code au client au téléphone.
- En l’absence de PostgreSQL au démarrage, le stockage mémoire est utilisé pour rendre l’essai local possible. Les données ne survivent pas au redémarrage dans ce mode.
