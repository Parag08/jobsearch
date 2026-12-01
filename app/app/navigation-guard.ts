"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export function useNavigationGuard(active: boolean, confirmLeave: (leave: () => void) => void, { formSelector = "[data-settings]", navigateEvent }: { formSelector?: string; navigateEvent?: string } = {}) {
  const router = useRouter();
  const confirm = useRef(confirmLeave);
  useEffect(() => { confirm.current = confirmLeave; }, [confirmLeave]);
  useEffect(() => {
    if (!active) return;
    let proceeding = false;
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    const protectedUrl = location.href;
    const pushGuardEntry = () => history.pushState(history.state, "");
    const popGuardEntry = (callback: () => void) => {
      window.addEventListener("popstate", (event) => {
        event.stopImmediatePropagation();
        callback();
      }, { capture: true, once: true });
      history.back();
    };
    const allow = (callback: () => void) => {
      confirm.current(() => {
        proceeding = true;
        callback();
      });
    };
    const allowNavigation = (callback: () => void) => {
      allow(() => {
        if (navigation) callback();
        else popGuardEntry(callback);
      });
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (proceeding) return;
      event.preventDefault();
      event.returnValue = true;
    };
    const click = (event: MouseEvent) => {
      if (proceeding || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download") || link.href === location.href) return;
      event.preventDefault();
      event.stopPropagation();
      allowNavigation(() => {
        const url = new URL(link.href);
        if (url.origin !== location.origin || link.dataset.settingsResult !== undefined) location.assign(url);
        else router.push(url.pathname + url.search + url.hash);
      });
    };
    const submit = (event: SubmitEvent) => {
      if (proceeding || !(event.target instanceof HTMLFormElement) || event.target.closest(formSelector)) return;
      const form = event.target;
      event.preventDefault();
      event.stopPropagation();
      allowNavigation(() => form.requestSubmit(event.submitter ?? undefined));
    };
    const traverse = (event: Event) => {
      const entry = event as Event & { navigationType: string; destination: { key: string } };
      if (proceeding || !event.cancelable || entry.navigationType !== "traverse" || !entry.destination.key) return;
      event.preventDefault();
      allow(() => (navigation as EventTarget & { traverseTo: (key: string) => void }).traverseTo(entry.destination.key));
    };
    const popstate = (event: PopStateEvent) => {
      if (proceeding || location.href !== protectedUrl) return;
      event.stopImmediatePropagation();
      pushGuardEntry();
      allow(() => history.go(-2));
    };
    const custom = (event: Event) => {
      if (proceeding) return;
      event.preventDefault();
      allowNavigation(() => router.push((event as CustomEvent<string>).detail));
    };
    if (navigateEvent) window.addEventListener(navigateEvent, custom);
    document.addEventListener("click", click, true);
    document.addEventListener("submit", submit, true);
    if (navigation) navigation.addEventListener("navigate", traverse);
    else {
      // The guard entry keeps the first Back on this page, before Next handles the pop.
      pushGuardEntry();
      window.addEventListener("popstate", popstate, true);
    }
    window.addEventListener("beforeunload", unload);
    return () => {
      if (navigateEvent) window.removeEventListener(navigateEvent, custom);
      document.removeEventListener("click", click, true);
      document.removeEventListener("submit", submit, true);
      if (navigation) navigation.removeEventListener("navigate", traverse);
      else {
        window.removeEventListener("popstate", popstate, true);
        if (!proceeding && location.href === protectedUrl) popGuardEntry(() => {});
      }
      window.removeEventListener("beforeunload", unload);
    };
  }, [active, router, formSelector, navigateEvent]);
}
