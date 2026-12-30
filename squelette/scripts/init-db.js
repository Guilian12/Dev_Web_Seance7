require('../src/db').initDatabase().then(() => {
  console.log('Base de données Cyclo\'Fix initialisée.');
  process.exit(0);
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
