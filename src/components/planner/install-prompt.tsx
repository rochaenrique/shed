"use client";

import { tellIt } from "@/logic/questions";
import { Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

const KEY = "shed.installDismissed";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * Install shed on this device (TODO P6), in the top bar. Chrome and Edge fire
 * `beforeinstallprompt`, so the button installs directly; Safari on iOS
 * can't, so the button explains Share → Add to Home Screen. Hidden once
 * installed or dismissed.
 */
export function InstallButton() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    if (standalone || localStorage.getItem(KEY)) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setHidden(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    // iOS Safari: no install event, only the share sheet
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    const t = setTimeout(() => {
      if (isIos) {
        setIos(true);
        setHidden(false);
      }
    }, 0);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      clearTimeout(t);
    };
  }, []);

  if (hidden) return null;
  return (
    <span className="flex items-center">
      <Button
        size="xs"
        variant="outline"
        title={ios ? "Add shed to your home screen: Share → Add to Home Screen. It works offline." : "Install shed as an app on this device. It works offline."}
        onClick={async () => {
          if (event) {
            await event.prompt();
            await event.userChoice.catch(() => undefined);
            setHidden(true);
          } else if (ios) void tellIt("Install shed", "Tap Share, then Add to Home Screen. It works offline.");
        }}
      >
        <Download /> Install
      </Button>
      <button
        type="button"
        aria-label="Don't offer install again"
        title="Don't offer again"
        onClick={() => {
          localStorage.setItem(KEY, "1");
          setHidden(true);
        }}
        className="p-1 text-muted-foreground hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
