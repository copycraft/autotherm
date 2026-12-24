"use client";

import { useCallback, useEffect, useState } from "react";
import {
  disablePush,
  enablePush,
  readPushState,
  removeDevice,
  sendTestPush,
  type PushState,
} from "./push-client";

const primary =
  "min-h-11 rounded-full bg-brand-600 px-5 text-sm font-bold text-white hover:bg-brand-500 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none disabled:opacity-60";
const secondary =
  "min-h-11 rounded-full px-5 text-sm font-semibold text-ink-700 ring-1 ring-ink-200 hover:bg-ink-100 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none disabled:opacity-60";

const MESSAGES = {
  loading: "Betöltés…",
  unsupported: "Ez a böngésző nem tud értesítést fogadni. Próbáld Chrome-ban.",
  "needs-install":
    "iPhone-on előbb tedd az admint a kezdőképernyőre: Safariban Megosztás → „Főképernyőhöz adás”. Utána onnan nyisd meg, lépj be, és itt kapcsold be az értesítéseket.",
  denied:
    "Ezen az eszközön le vannak tiltva az értesítések. Engedélyezd őket ennek az oldalnak a böngésző vagy a telefon beállításaiban, majd nyisd meg újra az admint.",
  error: "Az értesítések állapotát most nem sikerült lekérdezni. Próbáld újra később.",
};

export default function PushCard() {
  const [state, setState] = useState<PushState>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => setState(await readPushState()), []);

  useEffect(() => {
    const id = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(id);
  }, [refresh]);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setNotice("");
    try {
      setNotice((await action()) ?? "");
    } catch (err) {
      console.error("[push]", err);
      setNotice("Nem sikerült. Próbáld újra.");
    }
    await refresh();
    setBusy(false);
  }

  return (
    <section className="rounded-2xl bg-white p-5 ring-1 ring-ink-200">
      <h2 className="text-base font-extrabold text-ink-900">Értesítések ezen az eszközön</h2>
      {state.kind !== "on" && state.kind !== "off" ? (
        <p className="mt-2 text-sm leading-relaxed text-ink-600">{MESSAGES[state.kind]}</p>
      ) : (
        <>
          <p className="mt-2 text-sm leading-relaxed text-ink-600">
            {state.kind === "on"
              ? "Bekapcsolva: ez az eszköz jelez, ha új megkeresés érkezik bármelyik oldalról."
              : "Kapcsold be, és ez az eszköz jelez, ha új megkeresés érkezik bármelyik oldalról."}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {state.kind === "off" ? (
              <button type="button" disabled={busy} className={primary} onClick={() => void run(enablePush)}>
                Értesítések bekapcsolása
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  className={primary}
                  onClick={() =>
                    void run(async () =>
                      (await sendTestPush(state.endpoint!))
                        ? "Próbaértesítés elküldve."
                        : "A próbaértesítést nem sikerült elküldeni.",
                    )
                  }
                >
                  Próbaértesítés
                </button>
                <button type="button" disabled={busy} className={secondary} onClick={() => void run(disablePush)}>
                  Kikapcsolás
                </button>
              </>
            )}
          </div>
          {state.devices.some((d) => d.endpoint !== state.endpoint) && (
            <>
              <h3 className="mt-6 text-xs font-bold text-ink-500 uppercase">További eszközök</h3>
              <ul className="mt-2 divide-y divide-ink-100">
                {state.devices
                  .filter((d) => d.endpoint !== state.endpoint)
                  .map((d) => (
                    <li key={d.endpoint} className="flex items-center justify-between gap-3 py-2">
                      <span className="text-sm text-ink-700">
                        {d.name || "Eszköz"}
                        <span className="block text-xs text-ink-500">{d.created_at.slice(0, 10)} óta</span>
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        className={secondary}
                        onClick={() => void run(() => removeDevice(d.endpoint))}
                      >
                        Eltávolítás
                      </button>
                    </li>
                  ))}
              </ul>
            </>
          )}
        </>
      )}
      {notice && (
        <p className="mt-3 text-sm font-semibold text-ink-800" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
