import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Blocks,
  Coins,
  Cpu,
  Gauge,
  Globe,
  Layers,
  Radio,
  Server,
  Shield,
  Wifi,
} from "lucide-react";
import { api, useApiSource } from "@/lib/api/client";
import {
  ATOM,

  MAINNET_ID,
  MAX_SUPPLY,
  NETWORK_ID,
  TOKEN,
  type ApiBootstrap,
  type ApiHead,
  type ApiNode,
  type ApiState,
} from "@/lib/api/contract";
import { shortId } from "@/lib/ledger/hash";
import { errorStatusOf, healthLabel } from "@/lib/api/health";
import { SURFACE } from "@/lib/surfaces";
import { SourceSwitch } from "@/components/layout/source-switch";
import { DagMark } from "@/components/brand/dag-mark";
import { Button } from "@/components/ui/button";
import { StatCard } from "./stat-card";
import { HeightChart } from "./height-chart";

type HeightSample = { at: number; blocks: number };

const HISTORY_LEN = 60;

/** Atoms → KVNC string (no symbol; the card label carries it). */
function kvnc(atoms: number): string {
  return (atoms / ATOM).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function Dashboard() {
  const source = useApiSource();
  const isMainnet = source === "mainnet";

  const [head, setHead] = useState<ApiHead | null>(null);
  const [bootstrap, setBootstrap] = useState<ApiBootstrap | null>(null);
  const [node, setNode] = useState<ApiNode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const history = useRef<HeightSample[]>([]);

  useEffect(() => {
    // Mainnet has no public endpoint yet — show the placeholder, no polling.
    if (isMainnet) {
      setHead(null);
      setBootstrap(null);
      setNode(null);
      setError(null);
      setErrorStatus(null);
      history.current = [];
      return;
    }

    let alive = true;

    const pushSample = (h: ApiHead) => {
      const arr = history.current;
      arr.push({ at: Date.now(), blocks: h.blocks });
      if (arr.length > HISTORY_LEN) arr.splice(0, arr.length - HISTORY_LEN);
    };

    const report = (e: unknown) => {
      if (!alive) return;
      setError(e instanceof Error ? e.message : "source offline");
      setErrorStatus(errorStatusOf(e));
    };

    const loadHead = async () => {
      try {
        const h = await api<ApiHead>("/api/head");
        if (!alive) return;
        pushSample(h);
        setHead(h);
        setError(null);
        setErrorStatus(null);
      } catch (e) {
        report(e);
      }
    };
    const loadBootstrap = async () => {
      try {
        const b = await api<ApiBootstrap>("/api/bootstrap");
        if (alive) setBootstrap(b);
      } catch (e) {
        report(e);
      }
    };
    const loadState = async () => {
      try {
        const s = await api<ApiState>("/api/state");
        if (alive) setNode(s.node);
      } catch (e) {
        report(e);
      }
    };

    let inFlight = false;
    let delayMs = 2000;
    let timerId: number | null = null;
    let tickCount = 0;

    const clearScheduled = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = (ms: number) => {
      clearScheduled();
      if (!alive || (typeof document !== "undefined" && document.hidden)) return;
      timerId = window.setTimeout(() => void poll(), ms);
    };

    const poll = async () => {
      if (!alive || inFlight || (typeof document !== "undefined" && document.hidden)) return;
      inFlight = true;
      try {
        const promises: Promise<unknown>[] = [loadHead()];
        if (tickCount % 3 === 0) promises.push(loadBootstrap());
        if (tickCount % 6 === 0) promises.push(loadState());
        tickCount++;
        await Promise.all(promises);
        if (alive) {
          delayMs = 2000;
        }
      } catch (e) {
        if (alive) {
          report(e);
          delayMs = Math.min(delayMs * 2, 30000);
        }
      } finally {
        inFlight = false;
        if (alive) {
          scheduleNext(delayMs);
        }
      }
    };

    void poll();

    const handleVisibility = () => {
      if (!document.hidden && alive) {
        clearScheduled();
        delayMs = 2000;
        void poll();
      } else {
        clearScheduled();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      alive = false;
      clearScheduled();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [source, isMainnet]);

  if (isMainnet) {
    return <MainnetPlaceholder />;
  }

  const h = head;
  const b = bootstrap;
  const n = node;
  const samples = history.current;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 md:px-6 md:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] tracking-brand text-gold uppercase">
            dash · kovanica
          </p>
          <h1 className="font-display text-3xl tracking-tight text-fg">Network dashboard</h1>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            Node stats for the selected source, read from the active testnet RPC. Auto-refreshes;
            height is polled every 2&nbsp;s.
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="hidden font-mono text-[10px] tracking-wide text-subtle uppercase sm:inline">
            Source
          </span>
          <SourceSwitch />
        </div>
      </header>

      {error && (
        <div
          className={
            errorStatus === 503
              ? "rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
              : "rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger"
          }
        >
          {errorStatus === 503 ? `${healthLabel("stalled")} — ${error}` : error}
        </div>
      )}

      {!h && !error && (
        <p className="py-12 text-center text-sm text-muted">Loading live stats…</p>
      )}

      {h && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Headline stats">
          <StatCard
            icon={Globe}
            label="Network"
            value={h.network}
            sub="Hybrid PoW + GHOSTDAG · 4s target"
          />
          <StatCard
            icon={Blocks}
            label="Blocks"
            value={h.blocks.toLocaleString()}
            sub={`tip ${h.tip ? shortId(h.tip) : "n/a"}`}
            accent="gold"
          />
          <StatCard
            icon={Coins}
            label="Supply"
            value={n?.supply != null ? `${kvnc(n.supply)} ${TOKEN}` : "n/a"}
            sub={
              n?.supply != null
                ? `${((n.supply / MAX_SUPPLY) * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}% of ${kvnc(MAX_SUPPLY)} ${TOKEN} cap`
                : `cap ${kvnc(MAX_SUPPLY)} ${TOKEN} · not reported by RPC`
            }
          />
          <StatCard
            icon={Gauge}
            label="Subsidy / era"
            value={b ? `${kvnc(b.subsidy)} ${TOKEN}` : "—"}
            sub={
              n
                ? `spec · ×3/4 decay every ${n.halving_era.toLocaleString()} blocks · min fee ${h.min_fee.toLocaleString()} atoms`
                : `spec · min fee ${h.min_fee.toLocaleString()} atoms`
            }
          />
        </section>
      )}

      {h && (
        <section className="rounded-xl border border-border bg-surface p-4" aria-label="Block height">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[10px] tracking-wide text-subtle uppercase">
              <Activity className="size-3.5" />
              Block height
            </p>
            <p className="font-mono text-[10px] text-subtle uppercase">
              {h.health ? healthLabel(h.health.state) : "n/a"} · {h.blocks.toLocaleString()}
            </p>
          </div>
          <div className="mt-3 h-40">
            <HeightChart samples={samples} />
          </div>
        </section>
      )}

      {n && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Node metrics">
          <StatCard
            icon={Server}
            label="Peers"
            value={b ? String(b.peers.length) : "n/a"}
            sub="reported by active RPC"
          />
          <StatCard
            icon={Layers}
            label="Mempool"
            value={n.mempool != null ? n.mempool.toLocaleString() : "n/a"}
            sub="pending txs"
          />
          <StatCard
            icon={Cpu}
            label="Tx count"
            value={n.tx_count != null ? n.tx_count.toLocaleString() : "n/a"}
            sub={n.utxos != null ? `${n.utxos.toLocaleString()} utxos` : "utxo set not reported"}
          />
          <StatCard
            icon={Shield}
            label="Blue score"
            value={n.blue_score != null ? n.blue_score.toLocaleString() : "n/a"}
            sub={`${n.tips.length} tips`}
          />
        </section>
      )}

      {b && (
        <section className="rounded-xl border border-border bg-surface p-4" aria-label="P2P + upstream">
          <div className="flex items-center gap-2">
            <Wifi className="size-4 text-teal" />
            <p className="text-[10px] tracking-wide text-subtle uppercase">P2P / upstream</p>
          </div>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] tracking-wide text-subtle uppercase">Listen</dt>
              <dd className="mt-0.5 break-all font-mono text-xs text-fg">{b.listen ?? "n/a"}</dd>
            </div>
            <div>
              <dt className="text-[10px] tracking-wide text-subtle uppercase">Connected peers</dt>
              <dd className="mt-0.5 break-all font-mono text-xs text-fg">
                {b.peers.length > 0 ? b.peers.join(" · ") : "n/a"}
              </dd>
            </div>
          </dl>
          {b.upstream && (
            <div className="mt-3 rounded-lg border border-border px-3 py-2">
              <p className="text-[10px] tracking-wide text-subtle uppercase">Upstream probe</p>
              {b.upstream.ok ? (
                <p className="mt-1 flex items-center gap-2 font-mono text-sm text-ok">
                  <Radio className="size-3.5" />
                  OK · tip {b.upstream.head.tip ? shortId(b.upstream.head.tip) : "n/a"} · {b.upstream.head.blocks.toLocaleString()} blocks
                </p>
              ) : (
                <p className="mt-1 text-sm text-muted">{b.upstream.error}</p>
              )}
            </div>
          )}
        </section>
      )}

      <p className="text-center font-mono text-[11px] text-subtle">
        {NETWORK_ID} · chain ID 2 · {TOKEN} · Hybrid PoW + GHOSTDAG · no stake · 4s target · k=5 · v1.0.2-node (fc78fee) · mainnet 1.1.2027
      </p>
    </div>
  );
}

/** Placeholder panel for the mainnet tab — no live endpoint yet. */
function MainnetPlaceholder() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 md:px-6 md:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] tracking-brand text-gold uppercase">
            dash · kovanica
          </p>
          <h1 className="font-display text-3xl tracking-tight text-fg">Network dashboard</h1>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            Live node stats for the selected source.
          </p>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <span className="hidden font-mono text-[10px] tracking-wide text-subtle uppercase sm:inline">
            Source
          </span>
          <SourceSwitch />
        </div>
      </header>

      <div className="rounded-xl border border-border bg-surface px-6 py-12 text-center">
        <DagMark variant="gold" className="mx-auto size-10" />
        <p className="eyebrow mt-5">{MAINNET_ID} · KVNC</p>
        <h2 className="mt-2 font-display text-3xl tracking-tight text-fg italic">
          Public launch: 1.1.2027
        </h2>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
          The production network is being finalized. Live stats will appear here
          the moment the mainnet node opens its public endpoint.
        </p>
        <ul className="mx-auto mt-6 flex max-w-xl flex-wrap items-center justify-center gap-2 font-mono text-[10px] tracking-wide text-muted uppercase">
          <li className="rounded-md border border-border px-2 py-1">Hybrid PoW + GHOSTDAG</li>
          <li className="rounded-md border border-border px-2 py-1">No stake in consensus</li>
          <li className="rounded-md border border-border px-2 py-1">Testnet node v1.0.2-node (fc78fee)</li>
          <li className="rounded-md border border-border px-2 py-1">KovanicaHash PoW</li>
          <li className="rounded-md border border-border px-2 py-1">GHOSTDAG k=5</li>
          <li className="rounded-md border border-border px-2 py-1">4s target interval</li>
          <li className="rounded-md border border-border px-2 py-1">2.5 KVNC initial block reward</li>
          <li className="rounded-md border border-border px-2 py-1">cap {kvnc(MAX_SUPPLY)} {TOKEN}</li>
        </ul>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild variant="gold" className="h-11 px-6">
            <a href={SURFACE.explorer}>Open Testnet Explorer</a>
          </Button>
          <Button asChild variant="outline" className="h-11 px-6">
            <a href={SURFACE.wallet}>Open wallet</a>
          </Button>
        </div>
        <p className="mt-6 font-mono text-[10px] tracking-wide text-subtle uppercase">
          {MAINNET_ID} · {TOKEN}
        </p>
      </div>
    </div>
  );
}