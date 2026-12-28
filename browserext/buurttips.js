"use strict";
// Only a place from the allowlist leaves the page, on opening the extension.
async function buurtkaart() {
  const plaatsen =
    "Spijkenisse Oostvoorne Hellevoetsluis Hoogvliet Pernis Rozenburg Brielle Zuidland Abbenbroek Biert Geervliet Heenvliet Hekelingen Simonshaven Oudenhoorn Rockanje Tinte Vierpolders Zwartewaal".split(
      " ",
    );
  const info = document.getElementById("info");
  const select = document.getElementById("plaats");
  const link = document.getElementById("kaart");
  const basis = "https://kantoor.devreemakelaardij.nl/buurttips";
  const update = () => {
    link.href =
      basis +
      (select.value ? "?plaats=" + encodeURIComponent(select.value) : "");
  };
  document
    .getElementById("beheer")
    .addEventListener("click", () => chrome.runtime.openOptionsPage());
  select.addEventListener("change", update);
  for (const p of plaatsen) select.add(new Option(p, p));
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const url = new URL(tab.url);
    if (
      tab.id &&
      ["https://move.nl", "https://crm.realworks.nl"].includes(url.origin)
    ) {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [plaatsen],
        func: (toegestaan) => {
          if (
            !["https://move.nl", "https://crm.realworks.nl"].includes(
              location.origin,
            )
          )
            return "";
          const kop = document.querySelector("h1");
          const regels = [
            kop?.innerText,
            kop?.parentElement?.innerText?.slice(0, 260),
            document.title,
          ];
          const plaats = document.querySelector(
            'input[name="plaats"],input[name="woonplaats"]',
          )?.value;
          if (plaats) regels.unshift(plaats);
          for (const tekst of regels) {
            const regel = (tekst || "").toLowerCase();
            const p = toegestaan.find((naam) =>
              new RegExp(
                "(?:^|,\\s*|\\d{4}\\s?[a-z]{2}\\s+|\\s-\\s)" +
                  naam.toLowerCase() +
                  "\\b",
              ).test(regel),
            );
            if (p) return p;
          }
          return "";
        },
      });
      if (plaatsen.includes(result)) {
        select.value = result;
        update();
      }
    }
  } catch {
    /* The place picker is available even when the page disallows injection. */
  }
  try {
    const { webhookSecret } = await chrome.storage.local.get("webhookSecret");
    if (!webhookSecret) throw Error();
    const res = await fetch(
      "https://kantoor.devreemakelaardij.nl/api/buurttips?aantallen=1",
      {
        headers: { "x-webhook-secret": webhookSecret },
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
      },
    );
    if (!res.ok) throw Error();
    const aantallen = await res.json();
    const totaal = Object.values(aantallen)
      .filter(Number.isSafeInteger)
      .reduce((a, b) => a + b, 0);
    for (const optie of select.options) {
      if (optie.value)
        optie.textContent =
          optie.value + " (" + (Number(aantallen[optie.value]) || 0) + ")";
    }
    info.textContent = totaal + " kaartpunten in de interne kennisbank.";
  } catch {
    info.textContent =
      "Aantallen tijdelijk niet beschikbaar. Je kunt de kaart wel openen.";
  }
}
void buurtkaart();
