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
