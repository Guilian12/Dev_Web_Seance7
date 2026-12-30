require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('../src/db');

async function seed() {
  await db.initDatabase();
  const samples = [
    { firstName: 'Paul', lastName: 'Martin', email: 'paul.martin@example.fr', password: 'CycloFix2026' },
    { firstName: 'Nora', lastName: 'Benali', email: 'nora@example.fr', password: 'Atelier2026' }
  ];

  for (const sample of samples) {
    if (await db.findUserByEmail(sample.email)) continue;
    const passwordHash = await bcrypt.hash(sample.password, 12);
    await db.createUser({
      firstName: sample.firstName,
      lastName: sample.lastName,
      email: sample.email,
      passwordHash
    });
  }
  console.log('Comptes d\'essai prêts.');
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
