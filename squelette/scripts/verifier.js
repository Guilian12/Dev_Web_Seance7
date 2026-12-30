const fs = require('fs');
const path = require('path');

const required = [
  'serveur.js',
  'views/home.ejs',
  'views/register.ejs',
  'views/login.ejs',
  'views/account.ejs',
  'views/change-password.ejs',
  'views/forgot-request.ejs',
  'views/forgot-reset.ejs',
  'sql/schema.sql',
  'README.md'
];

const missing = required.filter((file) => !fs.existsSync(path.join(__dirname, '..', file)));
if (missing.length) {
  console.error('Fichiers manquants :', missing.join(', '));
  process.exit(1);
}
console.log('Structure Cyclo\'Fix complète.');
