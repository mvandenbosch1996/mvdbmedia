// node scripts/huis-hash.mjs "<wachtwoord>"  -> HUIS_PASSWORD_HASH (pbkdf2$100000$salt$hash)
import { pbkdf2Sync, randomBytes } from "node:crypto";
const pw = process.argv[2];
if (!pw || pw.length < 12) { console.error('Gebruik: node scripts/huis-hash.mjs "<wachtwoord van minimaal 12 tekens>"'); process.exit(1); }
const salt = randomBytes(16).toString("hex");
console.log(`pbkdf2$100000$${salt}$${pbkdf2Sync(pw, Buffer.from(salt, "hex"), 100000, 32, "sha256").toString("hex")}`);
