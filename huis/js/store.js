// Gedeelde app-state + kleine pub/sub.
export const S = { config: null, states: {}, haConfigured: false, zoneId: null, edit: false };
const subs = new Set();
export const subscribe = (fn) => subs.add(fn);
export const emit = () => subs.forEach((fn) => fn());

export const zone = () => S.config.zones.find((z) => z.id === S.zoneId) || S.config.zones[0];
export const zoneDevices = () => S.config.devices.filter((d) => d.zoneId === zone().id);
export const stateOf = (d) => S.states[d.id] || {};
