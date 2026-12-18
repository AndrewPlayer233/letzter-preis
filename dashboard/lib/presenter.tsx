"use client";

import { useQuery } from "convex/react";
import { createContext, useContext, useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";

const STORAGE = "lp-presenter-key";

type Presenter = { key: string; isPresenter: boolean };
const PresenterContext = createContext<Presenter>({ key: "", isPresenter: false });

/**
 * The presenter opens the dashboard once with /?key=…; the key is kept in this browser
 * and removed from the address bar. Everyone else watches. The server checks the key
 * on every steering call – this only decides what the page shows.
 */
export function PresenterProvider({ children }: { children: React.ReactNode }) {
  const [key, setKey] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("key");
    if (fromUrl) {
      window.localStorage.setItem(STORAGE, fromUrl);
      url.searchParams.delete("key");
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
    setKey(fromUrl ?? window.localStorage.getItem(STORAGE) ?? "");
  }, []);
  const ok = useQuery(api.dashboard.presenterOk, key ? { key } : "skip");
  return <PresenterContext.Provider value={{ key, isPresenter: ok === true }}>{children}</PresenterContext.Provider>;
}

export const usePresenter = () => useContext(PresenterContext);
