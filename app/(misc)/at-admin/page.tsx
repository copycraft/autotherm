"use client";

import { useCallback, useEffect, useState } from "react";
import type { BlogPost, Submission } from "@/app/lib/db";
import { adminFetch, SIGNED_OUT_EVENT } from "./api";
import CampaignsPanel from "./CampaignsPanel";
import InboxPanel from "./InboxPanel";
import { disablePush } from "./push-client";
import PushCard from "./PushCard";

/**
 * Admin - /at-admin (robots-disallowed), installable as an app.
 * Inbox of enquiries with notifications, multilingual blog editor, campaign
 * tracking and settings. Signing in sets a cookie that keeps the device
 * signed in (see lib/admin-auth.ts).
 */

const LANG_FIELDS = [
  { code: "hu", label: "Magyar" },
  { code: "en", label: "English" },
  { code: "de", label: "Deutsch" },
  { code: "ro", label: "Română" },
] as const;

type Tab = "submissions" | "blog" | "campaigns" | "settings";

interface PostDraft {
  id: number | null;
  hu_title: string;
  hu_content: string;
  en_title: string;
  en_content: string;
  de_title: string;
  de_content: string;
  ro_title: string;
  ro_content: string;
  image: string;
  published: boolean;
}

const EMPTY_DRAFT: PostDraft = {
  id: null,
  hu_title: "",
  hu_content: "",
  en_title: "",
  en_content: "",
  de_title: "",
  de_content: "",
  ro_title: "",
  ro_content: "",
  image: "",
  published: false,
};

const inputCls =
  "w-full rounded-xl border border-ink-200 bg-white px-4 py-2.5 text-base text-ink-900 focus:ring-2 sm:text-sm focus:ring-brand-500 focus-visible:outline-none";

export default function AdminPage() {
  const [password, setPassword] = useState("");
  /** null until the server has said whether this device is signed in. */
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [loginError, setLoginError] = useState("");
  const [tab, setTab] = useState<Tab>("submissions");

  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [draft, setDraft] = useState<PostDraft>(EMPTY_DRAFT);
  const [settings, setSettingsState] = useState({ apiKey: "", from: "", to: "", stats: { foundedYear: 1992, customers: 3000, annualConversions: 280, employees: 33 } });
  const [notice, setNotice] = useState("");

  const loadInbox = useCallback(async () => {
    const res = await adminFetch("submissions").catch(() => null);
    if (!res?.ok) return;
    const list = ((await res.json()).submissions ?? []) as Submission[];
    setSubmissions(list);
    const open = list.filter((s) => s.handled_at === null).length;
    navigator.setAppBadge?.(open).catch(() => {});
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [, postsRes, settingsRes] = await Promise.all([
        loadInbox(),
        adminFetch("blog"),
        adminFetch("settings"),
      ]);
      if (!postsRes.ok || !settingsRes.ok) return;
      const blog = await postsRes.json();
      const conf = await settingsRes.json();
      setPosts(blog.posts ?? []);
      setSettingsState({
        apiKey: conf.apiKey ?? "",
        from: conf.from ?? "",
        to: conf.to ?? "",
        stats: conf.stats ?? { foundedYear: 1992, customers: 3000, annualConversions: 280, employees: 33 },
      });
    } catch {
      setNotice("Nem sikerült betölteni az adatokat.");
    }
  }, [loadInbox]);

  useEffect(() => {
    // Notifications and the sign-in cookie only work over https.
    if (window.location.protocol === "http:" && window.location.hostname.endsWith(".hu")) {
      window.location.protocol = "https:";
      return;
    }
    const signedOut = () => setAuthed(false);
    window.addEventListener(SIGNED_OUT_EVENT, signedOut);
    adminFetch("session")
      .then((res) => {
        setOpenId(Number(new URLSearchParams(window.location.search).get("enquiry")) || null);
        setAuthed(res.ok);
      })
      .catch(signedOut);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, signedOut);
  }, []);

  useEffect(() => {
    if (authed) {
      const id = setTimeout(() => void loadAll(), 0);
      return () => clearTimeout(id);
    }
  }, [authed, loadAll]);

  // Keep the inbox fresh: on a push, when the app comes back to the front,
  // and once a minute while it is on screen.
  useEffect(() => {
    if (!authed) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void loadInbox();
    };
    const onMessage = (e: MessageEvent<{ type?: string; id?: number | null }>) => {
      const { type, id } = e.data ?? {};
      void loadInbox().then(() => {
        if (type !== "open") return;
        setTab("submissions");
        setOpenId(id ?? null);
      });
    };
    const timer = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    navigator.serviceWorker?.startMessages();
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [authed, loadInbox]);

  function openEnquiry(id: number | null) {
    setOpenId(id);
    window.history.replaceState(null, "", id ? `/at-admin?enquiry=${id}` : "/at-admin");
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const res = await adminFetch("session", "POST", { password }).catch(() => null);
    if (res?.ok) {
      setPassword("");
      setLoginError("");
      setAuthed(true);
    } else {
      setLoginError(
        res?.status === 401
          ? "Hibás jelszó."
          : res?.status === 429
            ? "Túl sok próbálkozás. Várj 5 percet."
            : res?.status === 503
              ? "Még nincs jelszó beállítva: add meg az ADMIN_PASSWORD értékét a Threedifyban."
              : "Nem sikerült belépni. Próbáld újra.",
      );
    }
  }

  async function signOut() {
    await disablePush().catch(() => {});
    await adminFetch("session", "DELETE").catch(() => {});
    navigator.clearAppBadge?.().catch(() => {});
    setSubmissions(null);
    setAuthed(false);
  }

  async function saveDraft() {
    const payload = {
      hu_title: draft.hu_title,
      hu_content: draft.hu_content,
      en_title: draft.en_title,
      en_content: draft.en_content,
      de_title: draft.de_title,
      de_content: draft.de_content,
      ro_title: draft.ro_title,
      ro_content: draft.ro_content,
      image: draft.image || null,
      published: draft.published ? 1 : 0,
    };
    const res = await adminFetch(
      "blog",
      draft.id ? "PUT" : "POST",
      draft.id ? { id: draft.id, ...payload } : payload,
    ).catch(() => null);
    if (!res?.ok) {
      setNotice("A mentés nem sikerült.");
      return;
    }
    setNotice("Elmentve.");
    setDraft(EMPTY_DRAFT);
    await loadAll();
  }

  async function removePost(id: number) {
    if (!window.confirm("Végleg törlöd ezt a bejegyzést?")) return;
    const res = await adminFetch("blog", "DELETE", { id }).catch(() => null);
    if (!res?.ok) setNotice("A törlés nem sikerült.");
    await loadAll();
  }

  async function saveSettings() {
    const res = await adminFetch("settings", "POST", settings).catch(() => null);
    setNotice(res?.ok ? "Beállítások elmentve." : "A mentés nem sikerült.");
  }

  if (authed === null) return <main className="min-h-screen bg-ink-950" aria-busy="true" />;

  if (!authed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-ink-950 px-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm rounded-3xl bg-white p-8 shadow-lifted"
        >
          <h1 className="text-xl font-extrabold tracking-tight text-ink-900">
            Autotherm Admin
          </h1>
          <label htmlFor="admin-pass" className="mt-6 block text-xs font-bold text-ink-600 uppercase">
            Jelszó
          </label>
          <input
            id="admin-pass"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputCls} mt-2`}
            autoFocus
          />
          {loginError && (
            <p className="mt-3 text-sm font-semibold text-red-600" role="alert">
              {loginError}
            </p>
          )}
          <button
            type="submit"
            className="mt-6 w-full rounded-full bg-brand-600 px-6 py-3 text-sm font-bold text-white hover:bg-brand-500 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
          >
            Belépés
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-ink-50 pb-24">
      <header className="bg-ink-950 px-4 py-4 sm:px-6 sm:py-5">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <h1 className="text-lg font-extrabold text-white">Autotherm Admin</h1>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-full px-4 py-2 text-sm font-semibold text-ink-300 ring-1 ring-white/15 hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-frost-400 focus-visible:outline-none"
          >
            Kilépés
          </button>
        </div>
      </header>

      <div className="mx-auto mt-5 max-w-6xl px-4 sm:mt-8 sm:px-6">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Az admin részei">
          {(
            [
              ["submissions", `Megkeresések (${submissions?.filter((s) => s.handled_at === null).length ?? 0})`],
              ["blog", `Blog (${posts.length})`],
              ["campaigns", "Kampányok"],
              ["settings", "Beállítások"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2.5 text-sm font-bold transition-colors focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none ${
                tab === id
                  ? "bg-brand-600 text-white"
                  : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <p className="mt-4 rounded-xl bg-brand-50 px-4 py-3 text-sm font-semibold text-brand-800 ring-1 ring-brand-200" role="status">
            {notice}
          </p>
        )}

        {tab === "submissions" && (
          <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[2fr_1fr]">
            <InboxPanel
              submissions={submissions}
              openId={openId}
              onOpen={openEnquiry}
              onChange={loadInbox}
            />
            <PushCard />
          </div>
        )}

        {tab === "campaigns" && <CampaignsPanel />}

        {tab === "blog" && (
          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-2xl bg-white p-6 ring-1 ring-ink-200">
              <h2 className="text-base font-extrabold text-ink-900">
                {draft.id ? `Bejegyzés szerkesztése (#${draft.id})` : "Új bejegyzés"}
              </h2>
              <div className="mt-4 flex flex-col gap-4">
                {LANG_FIELDS.map((l) => (
                  <div key={l.code}>
                    <p className="mb-1.5 text-xs font-bold text-ink-500 uppercase">{l.label}</p>
                    <input
                      type="text"
                      placeholder={`Cím (${l.label})`}
                      value={draft[`${l.code}_title`]}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, [`${l.code}_title`]: e.target.value }))
                      }
                      className={inputCls}
                    />
                    <textarea
                      placeholder={`Szöveg, Markdown (${l.label})`}
                      rows={4}
                      value={draft[`${l.code}_content`]}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, [`${l.code}_content`]: e.target.value }))
                      }
                      className={`${inputCls} mt-2 resize-y`}
                    />
                  </div>
                ))}
                <input
                  type="text"
                  placeholder="Kép címe (nem kötelező)"
                  value={draft.image}
                  onChange={(e) => setDraft((d) => ({ ...d, image: e.target.value }))}
                  className={inputCls}
                />
                <label className="flex items-center gap-2 text-sm font-semibold text-ink-700">
                  <input
                    type="checkbox"
                    checked={draft.published}
                    onChange={(e) => setDraft((d) => ({ ...d, published: e.target.checked }))}
                    className="h-4 w-4 accent-brand-600"
                  />
                  Közzétéve
                </label>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => void saveDraft()}
                    className="rounded-full bg-brand-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-brand-500 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
                  >
                    {draft.id ? "Mentés" : "Létrehozás"}
                  </button>
                  {draft.id && (
                    <button
                      type="button"
                      onClick={() => setDraft(EMPTY_DRAFT)}
                      className="rounded-full px-6 py-2.5 text-sm font-semibold text-ink-600 ring-1 ring-ink-200 hover:bg-ink-100 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
                    >
                      Mégse
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              {posts.map((p) => (
                <article key={p.id} className="rounded-2xl bg-white p-5 ring-1 ring-ink-200">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-ink-900">
                        #{p.id} {p.hu_title || p.en_title || "(cím nélkül)"}
                      </p>
                      <p className="mt-1 text-xs text-ink-400">
                        {p.published ? "Közzétéve" : "Piszkozat"} · {p.updated_at}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            id: p.id,
                            hu_title: p.hu_title ?? "",
                            hu_content: p.hu_content ?? "",
                            en_title: p.en_title ?? "",
                            en_content: p.en_content ?? "",
                            de_title: p.de_title ?? "",
                            de_content: p.de_content ?? "",
                            ro_title: p.ro_title ?? "",
                            ro_content: p.ro_content ?? "",
                            image: p.image ?? "",
                            published: p.published === 1,
                          })
                        }
                        className="rounded-full px-4 py-1.5 text-xs font-bold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
                      >
                        Szerkesztés
                      </button>
                      <button
                        type="button"
                        onClick={() => void removePost(p.id)}
                        className="rounded-full px-4 py-1.5 text-xs font-bold text-red-700 ring-1 ring-red-200 hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:outline-none"
                      >
                        Törlés
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          </div>
        )}

        {tab === "settings" && (
          <section className="mt-6 max-w-lg rounded-2xl bg-white p-6 ring-1 ring-ink-200">
            <h2 className="text-base font-extrabold text-ink-900">E-mail (Brevo, nem kötelező)</h2>
            <div className="mt-4 flex flex-col gap-4">
              <div>
                <label htmlFor="set-key" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Brevo API-kulcs
                </label>
                <input
                  id="set-key"
                  type="text"
                  value={settings.apiKey}
                  onChange={(e) => setSettingsState((s) => ({ ...s, apiKey: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="set-from" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Feladó címe
                </label>
                <input
                  id="set-from"
                  type="email"
                  value={settings.from}
                  onChange={(e) => setSettingsState((s) => ({ ...s, from: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="set-to" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Címzett címe
                </label>
                <input
                  id="set-to"
                  type="email"
                  value={settings.to}
                  onChange={(e) => setSettingsState((s) => ({ ...s, to: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <h2 className="mt-8 text-base font-extrabold text-ink-900">Számok a weboldalon</h2>
            <div className="mt-4 flex flex-col gap-4">
              <div>
                <label htmlFor="stat-founded" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Alapítás éve
                </label>
                <input
                  id="stat-founded"
                  type="number"
                  value={settings.stats.foundedYear}
                  onChange={(e) => setSettingsState((s) => ({ ...s, stats: { ...s.stats, foundedYear: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="stat-customers" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Elégedett ügyfelek
                </label>
                <input
                  id="stat-customers"
                  type="number"
                  value={settings.stats.customers}
                  onChange={(e) => setSettingsState((s) => ({ ...s, stats: { ...s.stats, customers: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="stat-conversions" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Éves átalakítások
                </label>
                <input
                  id="stat-conversions"
                  type="number"
                  value={settings.stats.annualConversions}
                  onChange={(e) => setSettingsState((s) => ({ ...s, stats: { ...s.stats, annualConversions: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="stat-employees" className="mb-1.5 block text-xs font-bold text-ink-500 uppercase">
                  Munkatársak
                </label>
                <input
                  id="stat-employees"
                  type="number"
                  value={settings.stats.employees}
                  onChange={(e) => setSettingsState((s) => ({ ...s, stats: { ...s.stats, employees: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </div>
              <button
                type="button"
                onClick={() => void saveSettings()}
                className="self-start rounded-full bg-brand-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-brand-500 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
              >
                Beállítások mentése
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
