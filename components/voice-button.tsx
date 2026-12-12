"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/* Minimal typings for the Web Speech API (Chrome/Edge expose webkitSpeechRecognition). */
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void;
  onresult: ((e: SpeechEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
};
type RecognitionCtor = new () => Recognition;

/**
 * Push-to-talk dictation. Calls onText with each finalised phrase and onInterim with
 * the live partial text. `lang` is a BCP-47 code such as en-IN, hi-IN, mr-IN.
 */
export function VoiceButton({ lang, onText, onInterim, className }: { lang: string; onText: (t: string) => void; onInterim?: (t: string) => void; className?: string }) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);

  useEffect(() => () => recRef.current?.stop(), []);

  function toggle() {
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      toast.error("Voice input isn't supported in this browser", { description: "Use Chrome or Edge, or type the notes." });
      return;
    }
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) onText(r[0].transcript.trim());
        else interim += r[0].transcript;
      }
      onInterim?.(interim);
    };
    rec.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") toast.error(`Voice input error: ${e.error}`);
    };
    rec.onend = () => {
      setListening(false);
      onInterim?.("");
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  }

  return (
    <Button type="button" variant={listening ? "destructive" : "outline"} onClick={toggle} className={cn(listening && "animate-pulse", className)}>
      {listening ? <Square /> : <Mic />}
      {listening ? "Stop" : "Speak"}
    </Button>
  );
}
