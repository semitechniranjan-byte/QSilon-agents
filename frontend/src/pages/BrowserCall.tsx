import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { IconMic, IconPhone, IconUser } from "../components/Icons";
import { getApiKey, getApiUrl } from "../api/client";
import { getTemplatePlaceholders, listTemplates } from "../api/endpoints";
import type { Template } from "../api/types";

/** The rate the page records and plays at. A browser has no telephone codec to respect. */
const RATE = 16000;

type Phase = "idle" | "connecting" | "live" | "ended" | "failed";

/** CUSTOMER_NAME -> "Customer name", so the form reads as a form. */
function prettyKey(key: string): string {
  const words = key.toLowerCase().split("_").filter(Boolean);
  if (!words.length) return key;
  return (
    words[0].charAt(0).toUpperCase() +
    words[0].slice(1) +
    (words.length > 1 ? " " + words.slice(1).join(" ") : "")
  );
}

function languagesOf(template: Template | null | undefined, useCase: string) {
  const languages = template?.use_cases?.[useCase]?.languages ?? {};
  // No cast here. The first version asserted a `system_prompt` field onto cfg, which
  // silenced the type checker about the one thing it could have caught: the field is
  // called `prompt`, so every language read as empty and Hindi showed "no prompt yet"
  // with a full prompt sitting in Templates.
  return Object.entries(languages).map(([key, cfg]) => ({
    key,
    ready: (cfg?.prompt ?? "").trim().length > 0,
  }));
}

function Card({
  Icon,
  title,
  subtitle,
  children,
}: {
  Icon: ComponentType<{ size?: number }>;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <Icon size={16} />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

/**
 * Capture runs in an AudioWorklet rather than a ScriptProcessor: the deprecated node runs
 * on the main thread, so a repaint or a GC pause becomes a gap in the audio the agent
 * hears, which sounds like the caller trailing off mid-sentence.
 */
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(new Float32Array(channel));
    return true;
  }
}
registerProcessor("tap", Tap);
`;

function toPcm16Base64(samples: Float32Array): string {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = "";
  // In chunks: one spread of a long buffer overflows the argument list.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
  }
  return btoa(binary);
}

function fromBase64(text: string): Int16Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

type Live = {
  ws: WebSocket | null;
  ctx: AudioContext | null;
  mic: MediaStream | null;
  node: AudioWorkletNode | null;
  src: MediaStreamAudioSourceNode | null;
  playAt: number;
  playing: AudioBufferSourceNode[];
};

export default function BrowserCall() {
  const { data: templates } = useQuery({ queryKey: ["templates"], queryFn: listTemplates });
  const template = templates?.[0] ?? null;
  const useCaseKeys = Object.keys(template?.use_cases ?? {});

  const [useCase, setUseCase] = useState("");
  const [language, setLanguage] = useState("");
  const [values, setValues] = useState<Record<string, string>>({ CUSTOMER_NAME: "" });
  const [cleanNoise, setCleanNoise] = useState(false);

  const [phase, setPhase] = useState<Phase>("idle");
  const [note, setNote] = useState("Ready when you are");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [agentSpeaking, setAgentSpeaking] = useState(false);

  const live = useRef<Live>({
    ws: null, ctx: null, mic: null, node: null, src: null, playAt: 0, playing: [],
  });
  const quietTimer = useRef<number | null>(null);

  const effectiveUseCase = useCase || template?.default_use_case || useCaseKeys[0] || "";
  const languages = languagesOf(template, effectiveUseCase);
  const effectiveLanguage =
    language || (languages.find((l) => l.ready)?.key ?? languages[0]?.key ?? "");
  const selectedReady = languages.find((l) => l.key === effectiveLanguage)?.ready !== false;

  // Which {PLACEHOLDER}s this script uses: only the prompt knows, and anything left
  // unfilled reaches the caller as a blank in mid-sentence.
  const { data: placeholderInfo } = useQuery({
    queryKey: ["templatePlaceholders", template?._id, effectiveUseCase, effectiveLanguage],
    queryFn: () =>
      getTemplatePlaceholders({
        template_id: template?._id,
        use_case: effectiveUseCase,
        language: effectiveLanguage,
      }),
    enabled: Boolean(effectiveUseCase),
  });
  const required = useMemo(
    () => placeholderInfo?.placeholders ?? ["CUSTOMER_NAME"],
    [placeholderInfo],
  );

  function dropQueue() {
    for (const source of live.current.playing) {
      try {
        source.stop();
      } catch {
        /* already finished */
      }
    }
    live.current.playing = [];
    live.current.playAt = 0;
    setAgentSpeaking(false);
  }

  // `keepAudio` is for the agent's own sign-off: the goodbye has already arrived and is
  // scheduled, so the call is over for the microphone but not yet for the speaker.
  function teardown(next: Phase, message: string, keepAudio = false) {
    const l = live.current;
    const tail = keepAudio && l.ctx ? Math.max(0, l.playAt - l.ctx.currentTime) : 0;
    const sources = keepAudio ? l.playing.slice() : [];
    if (!keepAudio) dropQueue();
    if (l.ws && l.ws.readyState === WebSocket.OPEN) {
      try {
        l.ws.send(JSON.stringify({ event: "stop" }));
      } catch {
        /* closing anyway */
      }
    }
    if (l.ws) {
      l.ws.onclose = null;
      try {
        l.ws.close();
      } catch {
        /* closing anyway */
      }
    }
    if (l.node) {
      l.node.port.onmessage = null;
      try {
        l.node.disconnect();
      } catch {
        /* detached */
      }
    }
    if (l.src) {
      try {
        l.src.disconnect();
      } catch {
        /* detached */
      }
    }
    l.mic?.getTracks().forEach((track) => track.stop());
    const ctx = l.ctx;
    const closeContext = () => {
      if (!ctx) return;
      try {
        void ctx.close();
      } catch {
        /* closed */
      }
    };
    if (tail > 0) {
      // Held open only as long as the goodbye still has to play.
      window.setTimeout(() => {
        for (const source of sources) {
          try {
            source.stop();
          } catch {
            /* finished on its own */
          }
        }
        closeContext();
      }, tail * 1000 + 250);
    } else {
      closeContext();
    }
    live.current = {
      ws: null, ctx: null, mic: null, node: null, src: null, playAt: 0, playing: [],
    };
    setLevel(0);
    setPhase(next);
    setNote(message);
  }

  // A tab closed mid-call leaves the session open on the server until it times out, so
  // the socket is shut down on the way out.
  useEffect(() => {
    return () => {
      if (live.current.ws) teardown("idle", "");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function enqueue(pcm: Int16Array) {
    const ctx = live.current.ctx;
    if (!ctx) return;
    const buffer = ctx.createBuffer(1, pcm.length, RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    // A small floor ahead of currentTime: scheduling at exactly now makes the first
    // frames of each chunk land late and click.
    const start = Math.max(ctx.currentTime + 0.02, live.current.playAt);
    source.start(start);
    live.current.playAt = start + buffer.duration;
    live.current.playing.push(source);
    source.onended = () => {
      live.current.playing = live.current.playing.filter((s) => s !== source);
    };

    setAgentSpeaking(true);
    if (quietTimer.current) window.clearTimeout(quietTimer.current);
    quietTimer.current = window.setTimeout(
      () => setAgentSpeaking(false),
      Math.max(250, (live.current.playAt - ctx.currentTime) * 1000),
    );
  }

  async function start() {
    setPhase("connecting");
    setNote("Connecting…");
    setSessionId(null);

    const ctx = new AudioContext({ sampleRate: RATE });
    live.current.ctx = ctx;

    // Started here rather than awaited first: building the agent takes a couple of
    // seconds, and the permission prompt is the one moment of a call where the caller
    // expects to wait. Doing them in turn spent both waits end to end.
    const ready = Promise.all([
      ctx.resume(),
      ctx.audioWorklet.addModule(
        URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" })),
      ),
      navigator.mediaDevices
        .getUserMedia({
          audio: {
            // Echo cancellation stays on whatever the noise box says: without it the
            // agent hears itself through the speakers and interrupts itself.
            echoCancellation: true,
            noiseSuppression: cleanNoise,
            autoGainControl: true,
            channelCount: 1,
          },
        })
        .then((stream) => {
          live.current.mic = stream;
        }),
    ]);

    const base = getApiUrl().replace(/^http/, "ws").replace(/\/$/, "");
    const ws = new WebSocket(base + "/browser-stream");
    live.current.ws = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          event: "start",
          // In the message, never on the URL: the server's access log prints every query
          // string it is sent, so a key put there is a key written to disk in clear.
          key: getApiKey(),
          use_case: effectiveUseCase,
          language: effectiveLanguage,
          format_values: Object.fromEntries(
            required.map((key) => [key, (values[key] ?? "").trim()]),
          ),
        }),
      );
    };
    ws.onmessage = (message) => {
      let data: { event?: string; session_id?: string; payload?: string; detail?: string };
      try {
        data = JSON.parse(message.data as string);
      } catch {
        return;
      }
      if (data.event === "started") {
        setSessionId(data.session_id ?? null);
        setPhase("live");
        setNote("Connected — say hello");
      } else if (data.event === "playAudio" && data.payload) {
        enqueue(fromBase64(data.payload));
      } else if (data.event === "clear") {
        dropQueue();
      } else if (data.event === "ended") {
        teardown("ended", "Roshini ended the call", true);
      } else if (data.event === "error") {
        teardown("failed", data.detail || "The agent could not start");
      }
    };
    ws.onerror = () => teardown("failed", "Could not reach the server");
    ws.onclose = () => teardown("ended", "Call ended");

    try {
      await ready;
    } catch (err) {
      teardown("failed", "No microphone: " + (err as Error).message);
      return;
    }
    // The socket may have failed while the permission prompt was open.
    if (!live.current.ctx || !live.current.mic) return;

    const src = ctx.createMediaStreamSource(live.current.mic);
    const node = new AudioWorkletNode(ctx, "tap");
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const samples = event.data;
      let peak = 0;
      for (let i = 0; i < samples.length; i++) {
        const value = Math.abs(samples[i]);
        if (value > peak) peak = value;
      }
      setLevel(peak);
      if (live.current.ws?.readyState === WebSocket.OPEN) {
        live.current.ws.send(
          JSON.stringify({ event: "media", payload: toPcm16Base64(samples) }),
        );
      }
    };
    src.connect(node);
    // Not connected to the destination: routing the microphone to the speakers would
    // play the caller back to themselves.
    live.current.src = src;
    live.current.node = node;
  }

  const busy = phase === "connecting";
  const onCall = phase === "live";
  const missing = required.filter((key) => !(values[key] ?? "").trim());

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Browser Call</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Talk to the agent from this page — no number, no carrier, nothing to pay per minute
        </p>
      </div>

      <Card
        Icon={IconPhone}
        title="Call Configuration"
        subtitle="The same script, voice and scoring a real call uses"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600">
            Use case <span className="text-red-500">*</span>
            <select
              value={effectiveUseCase}
              disabled={onCall || busy}
              onChange={(e) => {
                setUseCase(e.target.value);
                setLanguage("");
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm transition focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
            >
              {useCaseKeys.length === 0 && <option value="">No use cases configured</option>}
              {useCaseKeys.map((k) => (
                <option key={k} value={k}>
                  {template?.use_cases?.[k]?.label || k}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-medium text-slate-600">
            Language <span className="text-red-500">*</span>
            <select
              value={effectiveLanguage}
              disabled={onCall || busy}
              onChange={(e) => setLanguage(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm transition focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
            >
              {languages.length === 0 && <option value="">No languages configured</option>}
              {languages.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.key}
                  {l.ready ? "" : "  (no prompt yet)"}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!selectedReady && effectiveLanguage && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
            "{effectiveLanguage}" has no prompt configured yet —{" "}
            <Link to="/templates" className="font-medium underline">
              add one in Templates
            </Link>
            .
          </p>
        )}

        {required.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <IconUser size={13} />
              What the script asks for
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {required.map((key) => (
                <label key={key} className="block text-xs font-medium text-slate-600">
                  {prettyKey(key)}
                  <input
                    value={values[key] ?? ""}
                    disabled={onCall || busy}
                    onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                    autoComplete="off"
                    className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm transition focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                  />
                </label>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card Icon={IconMic} title="The call" subtitle="Your microphone, the agent's voice">
        <label className="mb-4 flex items-center gap-2 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={cleanNoise}
            disabled={onCall || busy}
            onChange={(e) => setCleanNoise(e.target.checked)}
          />
          Let the browser clean up background noise
        </label>

        <button
          type="button"
          disabled={busy || (!onCall && (missing.length > 0 || !selectedReady))}
          onClick={() => (onCall ? teardown("ended", "Call ended") : void start())}
          className={
            "h-11 w-full rounded-lg text-sm font-semibold text-white transition disabled:bg-slate-300 " +
            (onCall ? "bg-red-600 hover:bg-red-700" : "bg-indigo-600 hover:bg-indigo-700")
          }
        >
          {busy ? "Connecting…" : onCall ? "End the call" : "Start the call"}
        </button>

        {!onCall && !busy && missing.length > 0 && (
          <p className="mt-2 text-[11px] text-amber-600">
            Fill in {missing.map(prettyKey).join(", ")} first.
          </p>
        )}

        <div className="mt-4 flex items-center gap-2 text-sm">
          <span
            className={
              "h-2.5 w-2.5 flex-none rounded-full " +
              (phase === "live"
                ? "animate-pulse bg-green-500"
                : phase === "connecting"
                  ? "bg-amber-500"
                  : phase === "failed"
                    ? "bg-red-500"
                    : "bg-slate-300")
            }
          />
          <span className={phase === "failed" ? "text-red-600" : "text-slate-600"}>{note}</span>
          {agentSpeaking && (
            <span className="ml-auto rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
              Roshini speaking
            </span>
          )}
        </div>

        <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full bg-indigo-500 transition-[width] duration-75"
            style={{ width: `${Math.min(100, level * 160)}%` }}
          />
        </div>

        {sessionId && (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            This call is recorded in Conversations as{" "}
            <Link to={`/sessions/${sessionId}`} className="font-medium text-indigo-600 underline">
              {sessionId}
            </Link>
            {phase === "live" ? " — the transcript appears as you talk." : "."}
          </p>
        )}

        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
          Use headphones. On speakers the agent hears its own voice and keeps interrupting
          itself. Leave the noise box unticked to show how the agent itself copes with a
          noisy room — ticked, the browser cleans the audio before the agent ever hears it.
        </p>
      </Card>
    </div>
  );
}
