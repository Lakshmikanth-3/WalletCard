// Statements/plans bookkeeping. File store for the service, memory store for tests.
const fs = require("fs");
const path = require("path");

const empty = () => ({ purchases: [], plans: [] });

function fileStore(file = path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "db.json")) {
  return {
    load() {
      if (!fs.existsSync(file)) return empty();
      return JSON.parse(fs.readFileSync(file, "utf8")); // a corrupt file must fail loudly
    },
    save(db) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(db, null, 2));
    },
  };
}

function memoryStore() {
  let db = empty();
  return { load: () => JSON.parse(JSON.stringify(db)), save: (d) => (db = JSON.parse(JSON.stringify(d))) };
}

module.exports = { fileStore, memoryStore };
