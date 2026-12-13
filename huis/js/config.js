// Config opslaan (serieel, zodat verzoeken elkaar niet overschrijven).
import { api } from "./api.js";
import { S, emit } from "./store.js";
import { toast } from "./dom.js";

let chain = Promise.resolve();
export function saveConfig({ quiet = false } = {}) {
  chain = chain.then(async () => {
    try {
      const saved = await api.saveConfig(S.config);
      S.config = saved;
      if (!quiet) toast("Opgeslagen");
      emit();
    } catch (e) { toast(e.message || "Opslaan mislukt", true); }
  });
  return chain;
}

// Zoals saveConfig, maar geeft fouten door aan de aanroeper en past S.config pas aan na succes.
export function persistConfig(cfg) {
  const run = chain.then(async () => {
    const saved = await api.saveConfig(cfg);
    S.config = saved;
    emit();
    return saved;
  });
  chain = run.catch(() => {});
  return run;
}
