// Statische SVG-iconen (eigen markup, geen gebruikersdata).
const P = {
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  lamp: '<path d="M8 3h8l3 9H5zM12 12v8M8 21h8"/>',
  spot: '<path d="M5 4h14M7 4l-2 7h14l-2-7M9 15l-2 5M12 15v5M15 15l2 5"/>',
  camera: '<path d="M3 8h4l2-3h6l2 3h4v11H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  washer: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="14" r="4.5"/><path d="M8 6h.01M11 6h.01"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>',
  thermo: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',
  door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M4 21h16M14 12h.01"/>',
  fan: '<circle cx="12" cy="12" r="1.5"/><path d="M12 10.5C12 6 10 3 8 4s-1 5 4 6.5zM13.5 12c4.5 0 7.500-2 6.500-4s-5-1-6.500 4zM12 13.500C12 18 14 21 16 20s1-5-4-6.500zM10.500 12C6 12 3 14 4 16s5 1 6.500-4z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.700 1.700 0 0 0 .3 1.800l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.800-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.800.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.800 1.700 1.700 0 0 0-1.500-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.100 1.700 1.700 0 0 0-.3-1.800l-.1-.1a2 2 0 1 1 2.800-2.800l.1.100a1.700 1.700 0 0 0 1.800.3h0a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.800-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.100a1.700 1.700 0 0 0-.3 1.800v0a1.700 1.700 0 0 0 1.500 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.500 1z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
export const ICON_NAMES = Object.keys(P).filter((k) => !["gear", "close"].includes(k));
export const ICON_LABELS = { bulb: "Lamp", lamp: "Staande lamp", spot: "Spot", camera: "Camera", sun: "Zon", washer: "Wasmachine", plug: "Stekker", thermo: "Thermometer", door: "Deur", fan: "Ventilator" };
export const DEFAULT_ICON = { light: "bulb", camera: "camera", solar: "sun", washer: "washer", switch: "plug", sensor: "thermo" };

export function svg(name) {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[name] || P.bulb}</svg>`;
  return t.content.firstChild;
}
export const iconOf = (d) => d.icon || DEFAULT_ICON[d.type] || "bulb";
