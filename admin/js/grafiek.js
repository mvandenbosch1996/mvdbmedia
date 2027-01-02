// Staafgrafiek met twee reeksen per maand (omzet en kosten), getekend op de echte breedte zodat tekst leesbaar blijft.
// window.Grafiek.teken(el, rijen, euro): rijen = [{ label, omzet, kosten, verschil }].
(function () {
  "use strict";
  const H = 230, BOVEN = 24, ONDER = 26, LINKS = 40;

  // Ronde stappen: 1, 2 of 5 maal een macht van tien, ongeveer vier lijnen.
  function stap(bereik) {
    const ruw = bereik / 4;
    const macht = 10 ** Math.floor(Math.log10(ruw));
    return [1, 2, 5, 10].map((f) => f * macht).find((s) => s >= ruw);
  }
  const kort = (n) => (Math.abs(n) >= 1000 ? (n / 1000).toLocaleString("nl-NL", { maximumFractionDigits: 1 }) + "k" : n.toLocaleString("nl-NL"));

  function teken(el, rijen, euro) {
    const B = Math.max(260, el.clientWidth);
    const waarden = rijen.flatMap((r) => [r.omzet, r.kosten]);
    const hoog = Math.max(0, ...waarden), laag = Math.min(0, ...waarden);
    const s = stap(hoog - laag || 1000);
    const max = Math.ceil(hoog / s) * s || (laag ? 0 : s * 4), min = Math.floor(laag / s) * s;
    const y = (v) => BOVEN + (max - v) / (max - min) * (H - BOVEN - ONDER);
    const vak = (B - LINKS) / rijen.length;
    const staaf = Math.min(18, Math.max(5, (vak - 8) / 2));
    const nul = y(0);

    const kolom = (x, v, klasse) => {
      if (!v) return "";
      const h = Math.abs(y(v) - nul), r = Math.min(4, h, staaf / 2), k = v > 0 ? -1 : 1;
      return `<path class="staaf ${klasse}" d="M${x} ${nul}v${k * (h - r)}q0 ${k * r} ${r} ${k * r}h${staaf - 2 * r}q${r} 0 ${r} ${-k * r}V${nul}z"/>`;
    };
    let uit = "";
    for (let v = min; v <= max + s / 2; v += s) {
      const g = Math.round(v * 100) / 100;
      uit += `<line class="${g === 0 ? "nul" : "raster"}" x1="${LINKS}" x2="${B}" y1="${y(g)}" y2="${y(g)}"/><text x="${LINKS - 8}" y="${y(g) + 4}" text-anchor="end">${kort(g)}</text>`;
    }
    const top = rijen.reduce((b, r, i) => (r.omzet > rijen[b].omzet ? i : b), 0);
    rijen.forEach((r, i) => {
      const x = LINKS + i * vak, m = x + vak / 2;
      const naam = r.label.slice(0, 3).toLowerCase().replace("maa", "mrt");
      uit += `<rect class="vak" data-i="${i}" x="${x}" y="0" width="${vak}" height="${H}" rx="8"/>` +
        `<g pointer-events="none">${kolom(m - staaf - 1, r.omzet, "s-omzet")}${kolom(m + 1, r.kosten, "s-kosten")}` +
        `<text x="${m}" y="${H - 6}" text-anchor="middle">${vak < 30 ? naam[0] : naam}</text></g>`;
    });
    if (rijen[top].omzet > 0) {
      const m = LINKS + (top + 0.5) * vak;
      uit += `<text class="top" x="${Math.min(B - 30, Math.max(LINKS + 26, m))}" y="${y(rijen[top].omzet) - 7}" text-anchor="middle" pointer-events="none">${euro(rijen[top].omzet).replace(/,\d\d$/, "")}</text>`;
    }
    el.innerHTML = `<svg width="${B}" height="${H}" viewBox="0 0 ${B} ${H}" role="img" aria-label="Staafgrafiek van omzet en kosten per maand; de cijfers staan in de tabel eronder">${uit}</svg><div class="tip" hidden></div>`;

    const tip = el.querySelector(".tip");
    const wis = () => { tip.hidden = true; el.querySelector(".vak.aan")?.classList.remove("aan"); };
    el.onpointerleave = wis;
    el.onpointerover = el.onpointerdown = (e) => {
      const v = e.target.closest(".vak");
      if (!v) return;
      wis();
      v.classList.add("aan");
      const i = Number(v.dataset.i), r = rijen[i];
      tip.innerHTML = `<b>${r.label}</b>Omzet ${euro(r.omzet)}<br>Kosten ${euro(r.kosten)}<br>Winst ${euro(r.verschil)}`;
      tip.hidden = false;
      const m = LINKS + (i + 0.5) * vak, w = tip.offsetWidth;
      const links = m + vak / 2 + w > B ? m - vak / 2 - w : m + vak / 2;
      tip.style.transform = `translate(${Math.max(0, links)}px, 8px)`;
    };
  }
  window.Grafiek = { teken };
})();
