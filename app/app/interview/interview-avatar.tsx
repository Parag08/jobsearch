"use client";
import { useEffect, useState, type ComponentProps } from "react";
import dynamic from "next/dynamic";
import type { AgentAvatar as Avatar } from "./agent-avatar";
import ui from "../ui.module.css";

/** Keep the renderer intact; reduced motion never starts its WebGL loop. */
const AgentAvatar = dynamic(() => import("./agent-avatar").then((module) => module.AgentAvatar), { ssr: false });

export function InterviewAvatar(props: ComponentProps<typeof Avatar>) {
  const [motion, setMotion] = useState(false);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotion(!media.matches);
    update(); media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return motion ? <AgentAvatar {...props} /> : <div className={ui.agentCanvas} role="img" aria-label={props.label}><div className={ui.agentFallback} aria-hidden="true" /></div>;
}
