"use client";

import { usePathname } from "next/navigation";

/**
 * The path as the visitor sees it. The microsites are prerendered under their
 * internal tree ("/hearse/hu/miert-mi", see next.config.ts) while the browser
 * shows "/miert-mi"; comparing the raw pathname would make the server and the
 * browser render different menus (a hydration error).
 */
export function usePublicPathname(): string {
  const pathname = usePathname() ?? "/";
  const internal = /^\/(?:eco|hearse|pharma)(\/(?:hu|en|de|ro)(?:\/.*)?)$/.exec(pathname);
  if (!internal) return pathname;
  // Hungarian has no language prefix on the microsites.
  return internal[1].replace(/^\/hu(?=\/|$)/, "") || "/";
}
