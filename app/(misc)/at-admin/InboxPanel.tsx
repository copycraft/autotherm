"use client";

import { useEffect, useState } from "react";
import type { Submission } from "@/app/lib/db";
import { enquirySite } from "@/app/lib/enquiry-site";
import { adminFetch } from "./api";

const button =
  "inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-bold focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none disabled:opacity-60";

export default function InboxPanel({
  submissions,
  openId,
  onOpen,
  onChange,
}: {
  /** null while the first load is running. */
  submissions: Submission[] | null;
  openId: number | null;
  onOpen: (id: number | null) => void;
  onChange: () => Promise<unknown>;
}) {
  const [showHandled, setShowHandled] = useState(false);

  const selected = submissions?.find((s) => s.id === openId);
  // An opened enquiry stays in view even when it belongs to the other list.
  const handled = selected ? selected.handled_at !== null : showHandled;
  const shown = submissions?.filter((s) => (s.handled_at !== null) === handled) ?? [];
  const count = (h: boolean) => submissions?.filter((s) => (s.handled_at !== null) === h).length ?? 0;

  useEffect(() => {
    if (selected) document.getElementById(`enquiry-${selected.id}`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div>
      <div className="flex gap-2">
        {[false, true].map((h) => (
          <button
            key={String(h)}
            type="button"
            aria-pressed={handled === h}
            onClick={() => {
              onOpen(null);
              setShowHandled(h);
            }}
            className={`${button} ${handled === h ? "bg-ink-900 text-white" : "bg-white text-ink-600 ring-1 ring-ink-200 hover:bg-ink-100"}`}
          >
            {h ? "Elintézve" : "Nyitott"} ({count(h)})
          </button>
        ))}
      </div>

      {openId !== null && submissions && !selected && (
        <p className="mt-4 rounded-2xl bg-white p-5 text-sm text-ink-600 ring-1 ring-ink-200">
          Ezt a megkeresést már törölték.
        </p>
      )}

      <div className="mt-4 flex flex-col gap-3">
        {submissions === null && <p className="p-5 text-sm text-ink-500">Betöltés…</p>}
        {submissions && shown.length === 0 && (
          <p className="rounded-2xl bg-white p-8 text-center text-sm text-ink-500 ring-1 ring-ink-200">
            {handled ? "Még nincs elintézett megkeresés." : "Nincs nyitott megkeresés."}
          </p>
        )}
        {shown.map((s) => (
          <Enquiry
            key={s.id}
            enquiry={s}
            open={s.id === openId}
            onToggle={() => {
              setShowHandled(handled);
              onOpen(s.id === openId ? null : s.id);
            }}
            onChange={async () => {
              setShowHandled(handled);
              onOpen(null);
              await onChange();
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Enquiry({
  enquiry: s,
  open,
  onToggle,
  onChange,
}: {
  enquiry: Submission;
  open: boolean;
  onToggle: () => void;
  onChange: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send(method: "PATCH" | "DELETE", body: object) {
    setBusy(true);
    setFailed(false);
    try {
      if (!(await adminFetch("submissions", method, body)).ok) throw new Error();
      await onChange();
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <article id={`enquiry-${s.id}`} className="scroll-mt-4 rounded-2xl bg-white ring-1 ring-ink-200">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="w-full rounded-2xl p-5 text-left focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none"
      >
        <span className="flex items-baseline justify-between gap-3 text-xs">
          <span className="font-bold text-brand-700">{enquirySite(s.page)}</span>
          <span className="shrink-0 text-ink-500">{s.created_at.slice(0, 16)}</span>
        </span>
        <span className="mt-1 block font-bold break-words text-ink-900">{s.name}</span>
        {!open && <span className="mt-1 block truncate text-sm text-ink-600">{s.message}</span>}
      </button>

      {open && (
        <div className="px-5 pb-5">
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink-800">{s.message}</p>
          <p className="mt-4 text-sm break-words text-ink-600">
            {s.email}
            {s.phone && <span className="block">{s.phone}</span>}
          </p>
          <p className="mt-1 text-xs break-words text-ink-500">
            #{s.id} · {s.page ?? "-"} ({s.lang ?? "-"})
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {s.phone && (
              <a
                href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}
                className={`${button} bg-brand-600 text-white hover:bg-brand-500`}
              >
                Hívás
              </a>
            )}
            <a
              href={`mailto:${encodeURIComponent(s.email).replace("%40", "@")}`}
              className={`${button} bg-brand-600 text-white hover:bg-brand-500`}
            >
              E-mail
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={() => void send("PATCH", { id: s.id, handled: s.handled_at === null })}
              className={`${button} text-ink-700 ring-1 ring-ink-200 hover:bg-ink-100`}
            >
              {s.handled_at === null ? "Elintézve" : "Újranyitás"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Végleg törlöd ${s.name} megkeresését?`)) void send("DELETE", { id: s.id });
              }}
              className={`${button} text-red-700 ring-1 ring-red-200 hover:bg-red-50`}
            >
              Törlés
            </button>
          </div>
          {failed && (
            <p className="mt-3 text-sm font-semibold text-red-700" role="alert">
              Nem sikerült. Próbáld újra.
            </p>
          )}
        </div>
      )}
    </article>
  );
}
