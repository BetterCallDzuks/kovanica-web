import { parseAddr, toCanonicalAddress } from "@/lib/wallet/address";
import {
  buildContractCallRequest,
  buildContractReceiptRequest,
  buildContractStorageRequest,
  computeStorageSlotHex,
  encodeEscrowStorage,
  encodeHtlcStorage,
  encodeMultisigStorage,
  encodeNameEntry,
  encodeTokenMetadataStorage,
  encodeVaultStorage,
  isStorageBytesEmpty,
  type ContractCallRequest,
  type ContractCallResponse,
  type ContractReceiptResponse,
  type ContractStorageResponse,
  type RawContractTransactionReceipt,
} from "@/lib/contracts/dry-run";
import {
  BincodeReader,
  bytesToHex,
  decodeContractCall,
  hexToBytes,
  readBincodeString,
} from "@/lib/contracts/decoders";
import { hashHex } from "@/lib/ledger/hash";
import {
  linearize,
  mineBlock,
  recast,
  seedDag,
  selectedTip,
  tipsOf,
  TREASURY,
} from "@/lib/ledger/engine";
import type { Block, Tx } from "@/lib/ledger/types";
import {
  ATOM,
  DECIMALS,
  FOUNDER_AMOUNT,
  FOUNDER_SEED,
  HALVING_ERA,
  K,
  MIN_FEE,
  NETWORK_ID,
  SUBSIDY,
  TOKEN,
  type ApiBootstrap,
  type ApiDagBlock,
  type ApiHead,
  type ApiHistory,
  type ApiHistoryTx,
  type ApiNode,
  type ApiOrigins,
  type ApiPrepare,
  type ApiState,
  type ApiSubmit,
  type ApiUtxos,
} from "./contract";

type Outpoint = { tx: string; index: number };
type Utxo = Outpoint & { value: number; owner: string };
type Pending = {
  id: string;
  from: string;
  to: string;
  amount: number;
  fee: number;
  outpoint: Outpoint;
  sig: string;
  sighash: string;
};
type Hist = ApiHistoryTx & { owner: string };

type Store = {
  blocks: Block[];
  utxos: Utxo[];
  pending: Pending[];
  history: Hist[];
  mining: boolean;
  miner: string;
  originPulses: Record<string, number>;
};

function genesisUtxos(blocks: Block[]): { utxos: Utxo[]; history: Hist[] } {
  const utxos: Utxo[] = [];
  const history: Hist[] = [];
  for (const b of blocks) {
    b.txs.forEach((tx, i) => {
      const owner = tx.to ?? TREASURY;
      utxos.push({ tx: tx.id, index: i, value: tx.amount, owner });
      history.push({
        owner,
        block: b.id,
        tx: tx.id,
        kind: tx.coinbase ? "coinbase" : "in",
        delta: tx.amount,
      });
    });
  }
  return { utxos, history };
}

function seedPulses(): Record<string, number> {
  return {
    HRV: 14,
    USA: 11,
    DEU: 8,
    GBR: 6,
    IND: 5,
    BRA: 4,
    JPN: 3,
    FRA: 3,
    AUS: 2,
    NLD: 2,
    CAN: 2,
    POL: 1,
  };
}

function fresh(): Store {
  const blocks = recast(seedDag());
  const { utxos, history } = genesisUtxos(blocks);
  return {
    blocks,
    utxos,
    pending: [],
    history,
    mining: false,
    miner: TREASURY,
    originPulses: seedPulses(),
  };
}

const g = globalThis as typeof globalThis & { __kvnc?: Store; __kvncGen?: number };
const STORE_GEN = 3;
function store(): Store {
  if (!g.__kvnc || g.__kvncGen !== STORE_GEN) {
    g.__kvnc = fresh();
    g.__kvncGen = STORE_GEN;
  }
  return g.__kvnc;
}

function isAddr(s: string | null): s is string {
  return !!s && parseAddr(s) !== null;
}

function dagOf(blocks: Block[]): ApiDagBlock[] {
  return blocks.map((b) => ({
    id: b.id,
    parents: b.parents,
    selected_parent: b.selectedParent,
    work: b.work,
    timestamp_ms: b.timestamp,
    nonce: b.nonce,
    blue_score: b.blueScore,
    colour: b.colour,
    txs: b.txs.map((tx) => ({
      id: tx.id,
      coinbase: tx.coinbase,
      inputs: tx.coinbase ? 0 : 1,
      outputs: tx.to ? [{ value: tx.amount, owner: tx.to }] : [],
    })),
  }));
}

function nodeView(s: Store): ApiNode {
  const blocks = s.blocks;
  const tip = blocks.find((b) => b.id === selectedTip(blocks)) ?? blocks[0];
  const chainLen = blocks.filter((b) => b.colour === "chain" || b.colour === "genesis").length;
  const supply = s.utxos.reduce((n, u) => n + u.value, 0);
  const issuance = blocks.reduce((n, b) => n + (b.txs.find((t) => t.coinbase)?.amount ?? 0), 0);
  return {
    blocks: blocks.length,
    tips: tipsOf(blocks),
    selected_tip: tip.id,
    blue_score: tip.blueScore,
    blue_work: tip.work,
    k: K,
    subsidy: SUBSIDY,
    issuance,
    halving_era: HALVING_ERA,
    min_fee: MIN_FEE,
    genesis: blocks[0]?.id ?? "",
    supply,
    token: TOKEN,
    decimals: DECIMALS,
    miner: s.miner,
    atom: ATOM,
    ui: "local",
    utxos: s.utxos.length,
    chain_len: chainLen,
    mempool: s.pending.length,
    tx_count: blocks.reduce((n, b) => n + b.txs.length, 0),
    mining_info: {
      target_bits: null,
      difficulty: null,
      target_block_time_ms: 4000,
      ghostdag_k: K,
      mining_enabled: s.mining,
      pow_algorithm: "KovanicaHash",
    },
    dag: dagOf(blocks),
    order: linearize(blocks),
    pending: s.pending.map((p) => p.id),
  };
}

export function localHead(): ApiHead {
  const n = nodeView(store());
  return {
    network: NETWORK_ID,
    genesis: n.genesis,
    tip: n.selected_tip,
    blocks: n.blocks,
    min_fee: MIN_FEE,
    atom: ATOM,
    finality_depth: 100,
  };
}

export function localBootstrap(upstream: ApiBootstrap["upstream"]): ApiBootstrap {
  return {
    ...localHead(),
    network: NETWORK_ID,
    genesis: localHead().genesis,
    tip: localHead().tip,
    admission: "local",
    poa_enabled: false,
    atom: ATOM,
    token: TOKEN,
    k: K,
    subsidy: SUBSIDY,
    min_fee: MIN_FEE,
    finality_depth: 100,
    block_pruning_depth: 18446744073709551615,
    payload_pruning_depth: 1000,
    founder_amount: FOUNDER_AMOUNT,
    founder_seed: FOUNDER_SEED,
    max_supply: 90_200_000 * ATOM,
    burned: 0,
    circulating: 0,
    native_minted: 0,
    total: 0,
    listen: "local",
    peers: [],
    source: "local",
    upstream,
  };
}

export function localState(): ApiState {
  const s = store();
  const node = nodeView(s);
  const now = Date.now();
  return {
    selected: "alpha",
    mining: s.mining,
    faucet: true,
    allow_reset: true,
    operator: true,
    network: NETWORK_ID,
    listen: "local",
    peers: [],
    mesh: {
      now,
      queued: s.pending.length,
      nodes: [
        {
          name: "alpha",
          blocks: node.blocks,
          tip: node.selected_tip,
          peers: [],
          mempool: node.mempool,
        },
      ],
      events: [],
    },
    node,
    wallets: [{ seed: 1, address: TREASURY, balance: balanceOf(TREASURY) }],
    source: "local",
  };
}

function balanceOf(addr: string): number {
  const normalized = parseAddr(addr) ?? addr;
  return store().utxos.filter((u) => u.owner === normalized).reduce((n, u) => n + u.value, 0);
}

export function localUtxos(address: string): ApiUtxos | string {
  if (!isAddr(address)) return address ? "address must be 32 bytes" : "address required";
  const normalized = parseAddr(address) ?? address.toLowerCase();
  const utxos = store()
    .utxos.filter((u) => u.owner.toLowerCase() === normalized.toLowerCase())
    .map(({ tx, index, value }) => ({ tx, index, value }));
  const balance = utxos.reduce((n, u) => n + u.value, 0);
  return { address, balance, utxos };
}

export function localHistory(address: string): ApiHistory | string {
  if (!isAddr(address)) return address ? "address must be 32 bytes" : "address required";
  const s = store();
  const normalized = parseAddr(address) ?? address.toLowerCase();
  const txs = s.history.filter((h) => h.owner.toLowerCase() === normalized.toLowerCase()).map(({ owner: _o, ...rest }) => rest);
  return { address, balance: balanceOf(address), txs };
}

export function localOrigins(): ApiOrigins {
  return {
    pulses: Object.entries(store().originPulses).map(([iso3, pulses]) => ({ iso3, pulses })),
  };
}

export function localP2p(): { path: string; listen: string; peers: string[]; bootstrap: string } {
  return {
    path: "tcp",
    listen: "local",
    peers: [],
    bootstrap: "testnet.kovanica.online:8000",
  };
}

export function localBlocksDump(): string {
  return store().blocks.map((b) => b.id).join("\n");
}

export function localPrepare(from: string | null, to: string | null, amountRaw: string | null): ApiPrepare | string {
  const fromH = parseAddr(from ?? "");
  const toH = parseAddr(to ?? "");
  if (!fromH) return "from address required";
  if (!toH) return "to address required";
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount <= 0) return "amount required";
  const fee = MIN_FEE;
  const need = amount + fee;
  const owned = store()
    .utxos.filter((u) => u.owner.toLowerCase() === fromH)
    .sort((a, b) => b.value - a.value);
  const picked: typeof owned = [];
  let total = 0;
  for (const u of owned) {
    picked.push(u);
    total += u.value;
    if (total >= need) break;
  }
  if (total < need) return "insufficient balance";
  const change = total - need;
  const sighash = hashHex(
    `${fromH}|${toH}|${amount}|${picked.map((u) => `${u.tx}:${u.index}`).join(",")}|${fee}`,
  );
  return {
    ok: true,
    sighash,
    value: total,
    fee,
    change,
    outpoint: { tx: picked[0].tx, index: picked[0].index },
  };
}

export function localSubmit(
  from: string | null,
  to: string | null,
  amountRaw: string | null,
  sig: string | null,
): ApiSubmit | string {
  const prep = localPrepare(from, to, amountRaw);
  if (typeof prep === "string") return prep;
  if (!sig || !/^[0-9a-f]{128}$/i.test(sig)) return "sig must be 64 bytes";
  const id = hashHex(`pending:${prep.sighash}:${sig}:${Date.now()}`);
  store().pending.push({
    id,
    from: from as string,
    to: to as string,
    amount: Number(amountRaw),
    fee: prep.fee,
    outpoint: prep.outpoint,
    sig,
    sighash: prep.sighash,
  });
  return { ok: true, tx: id };
}

export function localSubmitTx(cleanHex: string): ApiSubmit | string {
  const rawBytes = hexToBytes(cleanHex);
  if (!rawBytes || rawBytes.length === 0) {
    return "invalid tx_hex: expected non-empty even-length hex";
  }

  // Decode bincode native transfer layout (sender32 || nonce8 || kind4=0 || to32 || amount8 || fee8 || sigLen8=64 || sig64 || hash32)
  if (rawBytes.length === 196) {
    const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
    const kindTag = view.getUint32(40, true);
    const sigLen = view.getBigUint64(92, true);
    if (kindTag === 0 && sigLen === 64n) {
      const fromHex = bytesToHex(rawBytes.slice(0, 32));
      const toHex = bytesToHex(rawBytes.slice(44, 76));
      const amount = view.getBigUint64(76, true);
      const sigHex = bytesToHex(rawBytes.slice(100, 164));
      if (amount > 0n && amount <= BigInt(Number.MAX_SAFE_INTEGER)) {
        const submitted = localSubmit(fromHex, toHex, amount.toString(), sigHex);
        if (typeof submitted !== "string") {
          return submitted;
        }
      }
    }
  }

  const id = hashHex(`raw_tx:${cleanHex}`);
  const s = store();
  if (!s.pending.some((p) => p.id === id)) {
    s.pending.push({
      id,
      from: "raw_tx",
      to: "raw_tx",
      amount: 0,
      fee: MIN_FEE,
      outpoint: { tx: id, index: 0 },
      sig: "",
      sighash: id,
    });
  }
  return { ok: true, tx: id };
}

function spend(s: Store, op: Outpoint): Utxo | null {
  const i = s.utxos.findIndex((u) => u.tx === op.tx && u.index === op.index);
  if (i < 0) return null;
  const [u] = s.utxos.splice(i, 1);
  return u ?? null;
}

function addTx(block: Block, tx: Tx, outputs: { owner: string; value: number }[]) {
  block.txs.push(tx);
  const s = store();
  outputs.forEach((o, index) => {
    s.utxos.push({ tx: tx.id, index, value: o.value, owner: o.owner });
    s.history.push({
      owner: o.owner,
      block: block.id,
      tx: tx.id,
      kind: tx.coinbase ? "coinbase" : "in",
      delta: o.value,
    });
  });
}

export function localProduce(): { ok: true; block: string } | string {
  const s = store();
  if (s.pending.length === 0) return "mempool empty";
  const miner = s.miner;
  const block = mineBlock(s.blocks, undefined, miner);
  block.txs = block.txs.filter((t) => t.coinbase);
  const cb = block.txs[0];
  if (cb && miner) {
    const minerH = parseAddr(miner) ?? miner;
    s.utxos.push({ tx: cb.id, index: 0, value: cb.amount, owner: minerH });
    s.history.push({ owner: minerH, block: block.id, tx: cb.id, kind: "coinbase", delta: cb.amount });
  }
  const queued = s.pending.splice(0, s.pending.length);
  for (const p of queued) {
    const spent = spend(s, p.outpoint);
    if (!spent) continue;
    const fromH = parseAddr(p.from) ?? p.from;
    const toH = parseAddr(p.to) ?? p.to;
    s.history.push({
      owner: fromH,
      block: block.id,
      tx: p.id,
      kind: "out",
      delta: -(p.amount + p.fee),
    });
    const outs: { owner: string; value: number }[] = [{ owner: toH, value: p.amount }];
    const change = spent.value - p.amount - p.fee;
    if (change > 0) outs.push({ owner: fromH, value: change });
    const tx: Tx = { id: p.id, coinbase: false, from: p.from, to: p.to, amount: p.amount };
    addTx(block, tx, outs);
  }
  s.blocks = recast([...s.blocks, block]);
  return { ok: true, block: block.id };
}

export function localMine(): { ok: true; block: string } {
  const s = store();
  const block = mineBlock(s.blocks, undefined, s.miner);
  const cb = block.txs[0];
  if (cb && s.miner) {
    const minerH = parseAddr(s.miner) ?? s.miner;
    s.utxos.push({ tx: cb.id, index: 0, value: cb.amount, owner: minerH });
    s.history.push({ owner: minerH, block: block.id, tx: cb.id, kind: "coinbase", delta: cb.amount });
  }
  s.blocks = recast([...s.blocks, block]);
  return { ok: true, block: block.id };
}

export function localFaucet(
  to: string | null,
  amountRaw: string | null,
  _kindRaw: string | null = null,
): { ok: true; tx: string } | string {
  if (!isAddr(to)) return "to address required";
  const amount = Number(amountRaw ?? ATOM);
  if (!Number.isFinite(amount) || amount <= 0) return "amount required";
  const kind = "faucet";
  const s = store();
  const block = mineBlock(s.blocks, [selectedTip(s.blocks)], s.miner);
  const id = hashHex(`faucet:${kind}:${to}:${amount}:${Date.now()}`);
  const tx: Tx = { id, coinbase: false, from: kind, to, amount };
  addTx(block, tx, [{ owner: parseAddr(to) ?? to, value: amount }]);
  s.history[s.history.length - 1] = {
    owner: parseAddr(to) ?? to,
    block: block.id,
    tx: id,
    kind,
    delta: amount,
  };
  s.blocks = recast([...s.blocks, block]);
  return { ok: true, tx: id };
}

export function localFeeEstimate(amountRaw: string | null): { ok: true; slow: number; normal: number; fast: number } | string {
  let amount = 0;
  if (amountRaw !== null) {
    amount = Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 0) return "amount invalid";
  }
  const s = store();
  
  if (s.pending.length === 0) return { ok: true, slow: MIN_FEE, normal: MIN_FEE + 1, fast: MIN_FEE + 2 };
  
  const fees = s.pending.map((p) => p.fee).sort((a, b) => a - b);
  const p50 = fees[Math.min(fees.length - 1, Math.floor(fees.length * 0.5))];
  const p90 = fees[Math.min(fees.length - 1, Math.floor(fees.length * 0.9))];
  
  let slow = Math.max(MIN_FEE, p50);
  let normal = Math.max(MIN_FEE, p90);
  let fast = Math.max(MIN_FEE, Math.round(p90 * 1.2));
  
  if (amount > ATOM) {
      slow = Math.round(slow * 1.2);
      normal = Math.round(normal * 1.2);
      fast = Math.round(fast * 1.2);
  }
  
  return { ok: true, slow, normal, fast };
}

export function localMining(on: string | null): { ok: true; mining: boolean } {
  store().mining = on === "1" || on === "true";
  return { ok: true, mining: store().mining };
}

export function localMiner(addr: string | null): { ok: true; miner: string } | string {
  if (!isAddr(addr)) return "addr required";
  store().miner = parseAddr(addr) ?? addr;
  return { ok: true, miner: addr };
}

export function localReset(): { ok: true } {
  g.__kvnc = fresh();
  g.__kvncGen = STORE_GEN;
  return { ok: true };
}

export function localOrigin(iso3: string | null): { ok: true; iso3: string; pulses: number } | string {
  if (!iso3 || !/^[A-Z]{3}$/i.test(iso3)) return "iso3 required";
  const code = iso3.toUpperCase();
  const s = store();
  s.originPulses[code] = (s.originPulses[code] ?? 0) + 1;
  return { ok: true, iso3: code, pulses: s.originPulses[code] };
}

const LOCAL_NAME_ENTRIES: Record<
  string,
  { ownerByte: number; pubkeyByte: number; relays: string[] }
> = {
  alice: {
    ownerByte: 0x11,
    pubkeyByte: 0xa1,
    relays: ["https://relay1.kovanica.online", "https://relay2.kovanica.online"],
  },
  kovanica: {
    ownerByte: 0x22,
    pubkeyByte: 0xb2,
    relays: ["https://relay1.kovanica.online"],
  },
};

/**
 * Deterministic read-only contract dry-run simulator for `source=local`.
 * Mirrors the `kovanica_call` + `kovanica_estimateGas` response contract.
 */
export function localContractCall(
  rawBody: Partial<Record<keyof ContractCallRequest, unknown>>,
): ContractCallResponse | string {
  const started = Date.now();
  const built = buildContractCallRequest(rawBody);
  if (!built.ok) return built.error;

  const { call } = built;
  const entry = (call.entry ?? "call").toLowerCase();
  const argBytes = hexToBytes(call.data) ?? new Uint8Array(0);
  const codeBytes = 4096;

  if (call.gas) {
    const gasLimit = BigInt(call.gas);
    if (gasLimit < 21_000n) {
      return {
        ok: false,
        reverted: true,
        error: "Execution reverted or failed: OutOfGas (code -9): gas limit below 21,000 base cost",
        codeBytes,
        latencyMs: Math.max(1, Date.now() - started),
        source: "local",
        rpcMethod: "kovanica_call",
        call,
      };
    }
  }

  if (entry === "name_resolve") {
    const reader = new BincodeReader(argBytes);
    const name = readBincodeString(reader);
    if (name === null || !reader.isEof()) {
      return {
        ok: false,
        reverted: true,
        error: "Execution reverted or failed: InvalidInput (code -3): expected Bincode (String,)",
        codeBytes,
        latencyMs: Math.max(1, Date.now() - started),
        source: "local",
        rpcMethod: "kovanica_call",
        call,
      };
    }
    const record = LOCAL_NAME_ENTRIES[name.trim().toLowerCase()];
    if (!record) {
      return {
        ok: false,
        reverted: true,
        error: `Execution reverted or failed: NotFound (code -5): name '${name}' is not registered in local fixture`,
        codeBytes,
        latencyMs: Math.max(1, Date.now() - started),
        source: "local",
        rpcMethod: "kovanica_call",
        call,
      };
    }
    const owner = new Uint8Array(32).fill(record.ownerByte);
    const pubkey = new Uint8Array(32).fill(record.pubkeyByte);
    const encoded = encodeNameEntry(owner, pubkey, record.relays);
    return {
      ok: true,
      reverted: false,
      outputHex: `0x${bytesToHex(encoded)}`,
      gasUsed: 24_850,
      codeBytes,
      latencyMs: Math.max(1, Date.now() - started),
      source: "local",
      rpcMethod: "kovanica_call",
      call,
    };
  }

  if (
    entry === "name_register" ||
    entry === "token_transfer" ||
    entry === "nft_mint" ||
    entry === "escrow_create" ||
    entry === "htlc_create" ||
    entry === "vault_create"
  ) {
    const decoded = decodeContractCall(entry, argBytes);
    if (!decoded.recognized) {
      return {
        ok: false,
        reverted: true,
        error: `Execution reverted or failed: InvalidInput (code -3): ${decoded.error ?? "malformed bincode payload"}`,
        codeBytes,
        latencyMs: Math.max(1, Date.now() - started),
        source: "local",
        rpcMethod: "kovanica_call",
        call,
      };
    }
    return {
      ok: true,
      reverted: false,
      outputHex: "0x",
      gasUsed: 31_400 + argBytes.length * 16,
      codeBytes,
      latencyMs: Math.max(1, Date.now() - started),
      source: "local",
      rpcMethod: "kovanica_call",
      call,
    };
  }

  return {
    ok: true,
    reverted: false,
    outputHex: argBytes.length > 0 ? `0x${bytesToHex(argBytes)}` : "0x",
    gasUsed: 22_100 + argBytes.length * 12,
    codeBytes,
    latencyMs: Math.max(1, Date.now() - started),
    source: "local",
    rpcMethod: "kovanica_call",
    call,
  };
}

function buildLocalStorageFixtures(): Map<string, Uint8Array> {
  const fixtures = new Map<string, Uint8Array>();
  const addKey = (key: string, bytes: Uint8Array) => {
    const slot = computeStorageSlotHex(key);
    if (slot.ok) {
      fixtures.set(slot.slotHex, bytes);
    }
  };

  for (const [name, entry] of Object.entries(LOCAL_NAME_ENTRIES)) {
    const owner = new Uint8Array(32).fill(entry.ownerByte);
    const pubkey = new Uint8Array(32).fill(entry.pubkeyByte);
    addKey(`name:${name}`, encodeNameEntry(owner, pubkey, entry.relays));
  }

  const tokenBytes = encodeTokenMetadataStorage({
    name: "Kovanica Test Token",
    symbol: "KVNT",
    decimals: 9,
    totalSupply: 1_000_000_000_000_000n,
    owner: new Uint8Array(32).fill(0x11),
    paused: false,
  });
  addKey("token:meta", tokenBytes);
  addKey("kvnc/v1/state", tokenBytes);

  const nftBytes = encodeTokenMetadataStorage({
    name: "Kovanica Genesis Artifacts",
    symbol: "KVNFT",
    decimals: 0,
    totalSupply: 256n,
    owner: new Uint8Array(32).fill(0x22),
    paused: false,
  });
  addKey("nft:meta", nftBytes);

  addKey(
    "escrow:1",
    encodeEscrowStorage(
      [new Uint8Array(32).fill(0x11), new Uint8Array(32).fill(0x22)],
      2,
      5_000_000_000n,
      1_800_000_000n,
    ),
  );

  addKey(
    "htlc:1",
    encodeHtlcStorage(
      new Uint8Array(32).fill(0xcc),
      1_800_000_000n,
      new Uint8Array(32).fill(0x11),
      2_500_000_000n,
    ),
  );

  addKey(
    "vault:1",
    encodeVaultStorage(
      new Uint8Array(32).fill(0x22),
      1_900_000_000n,
      10_000_000_000n,
    ),
  );

  addKey(
    "multisig:state",
    encodeMultisigStorage(
      [
        new Uint8Array(32).fill(0x11),
        new Uint8Array(32).fill(0x22),
        new Uint8Array(32).fill(0x33),
      ],
      2,
    ),
  );

  return fixtures;
}

const LOCAL_STORAGE_FIXTURES = buildLocalStorageFixtures();

/**
 * Deterministic read-only contract storage slot simulator for `source=local`.
 * Mirrors the `kovanica_getStorageAt(contract, slotHex)` response contract.
 */
export function localContractStorage(
  rawBody: Partial<Record<string, unknown>>,
): ContractStorageResponse | string {
  const started = Date.now();
  const built = buildContractStorageRequest(rawBody);
  if (!built.ok) return built.error;

  const { query } = built;
  const recordBytes = LOCAL_STORAGE_FIXTURES.get(query.slotHex) ?? new Uint8Array(0);
  const emptyCheck = isStorageBytesEmpty(recordBytes);
  const storageHex = recordBytes.length > 0 ? `0x${bytesToHex(recordBytes)}` : "0x";

  return {
    ok: true,
    storageHex,
    isEmpty: emptyCheck.isEmpty,
    byteLength: recordBytes.length,
    codeBytes: 4096,
    latencyMs: Math.max(1, Date.now() - started),
    source: "local",
    rpcMethod: "kovanica_getStorageAt",
    query,
  };
}

/**
 * Deterministic read-only transaction receipt simulator for `source=local`.
 * Mirrors the `kovanica_getTransactionReceipt(txHash)` response contract:
 * - `0x00...00` (all zeros) -> `null` (pending / not yet mined)
 * - `0xdead...` -> reverted receipt (`status: "0x0"`)
 * - `0x11...`, `0xaa...`, or any other 32-byte hash -> successful receipt (`status: "0x1"`)
 *   with emitted Bincode `NameEntry` and `TokenMetadata` logs.
 */
export function localContractReceipt(
  rawBody: Partial<Record<string, unknown>>,
): ContractReceiptResponse | string {
  const started = Date.now();
  const built = buildContractReceiptRequest(rawBody);
  if (!built.ok) return built.error;

  const { query } = built;
  const cleanHash = query.txHash.replace(/^0x/i, "").toLowerCase();

  // All-zero hash or prefix `0000` represents a pending / unmined transaction
  if (/^0+$/.test(cleanHash) || cleanHash.startsWith("0000")) {
    return {
      ok: true,
      found: false,
      receipt: null,
      latencyMs: Math.max(1, Date.now() - started),
      source: "local",
      rpcMethod: "kovanica_getTransactionReceipt",
      query,
    };
  }

  const demoContract =
    toCanonicalAddress("0000000000000000000000000000000000000000000000000000000000000001") ??
    "0000000000000000000000000000000000000000000000000000000000000001";
  const demoSender =
    toCanonicalAddress("11".repeat(32)) ?? `0x${"11".repeat(32)}`;
  const demoBlockHash =
    "0x3b6a27bcceb6a42d62a3a8d02a6f0d73653215771de243a63ac048a18b59da29";

  // `0xdead...` represents a reverted Wasmi contract transaction receipt
  if (cleanHash.startsWith("dead")) {
    const revertedReceipt: RawContractTransactionReceipt = {
      transactionHash: query.txHash,
      status: "0x0",
      gasUsed: "0x5460", // 21,600
      blockHash: demoBlockHash,
      blockNumber: "0x30a2", // 12,450
      from: demoSender,
      to: demoContract,
      contractAddress: demoContract,
      revertReason: "Execution reverted: NotFound (code -5): target record does not exist",
      logs: [],
    };
    return {
      ok: true,
      found: true,
      receipt: revertedReceipt,
      latencyMs: Math.max(1, Date.now() - started),
      source: "local",
      rpcMethod: "kovanica_getTransactionReceipt",
      query,
    };
  }

  // Default / `0x11...` / `0xaa...`: successful receipt with Bincode NameEntry & TokenMetadata logs
  const nameEntryBytes = encodeNameEntry(
    new Uint8Array(32).fill(0x11),
    new Uint8Array(32).fill(0xa1),
    ["https://relay1.kovanica.online", "https://relay2.kovanica.online"],
  );
  const tokenMetaBytes = encodeTokenMetadataStorage({
    name: "Kovanica Test Token",
    symbol: "KVNT",
    decimals: 9,
    totalSupply: 1_000_000_000_000_000n,
    owner: new Uint8Array(32).fill(0x11),
    paused: false,
  });

  const nameTopic = computeStorageSlotHex("event:NameRegistered");
  const tokenTopic = computeStorageSlotHex("event:TokenMetadataUpdated");

  const successReceipt: RawContractTransactionReceipt = {
    transactionHash: query.txHash,
    status: "0x1",
    gasUsed: "0xd41c", // 54,300
    blockHash: demoBlockHash,
    blockNumber: "0x30a2", // 12,450
    from: demoSender,
    to: demoContract,
    contractAddress: demoContract,
    logs: [
      {
        logIndex: 0,
        address: demoContract,
        topics: [nameTopic.ok ? nameTopic.slotHex : `0x${"a1".repeat(32)}`, "name:alice"],
        data: `0x${bytesToHex(nameEntryBytes)}`,
      },
      {
        logIndex: 1,
        address: demoContract,
        topics: [tokenTopic.ok ? tokenTopic.slotHex : `0x${"b2".repeat(32)}`, "token:meta"],
        data: `0x${bytesToHex(tokenMetaBytes)}`,
      },
    ],
  };

  return {
    ok: true,
    found: true,
    receipt: successReceipt,
    latencyMs: Math.max(1, Date.now() - started),
    source: "local",
    rpcMethod: "kovanica_getTransactionReceipt",
    query,
  };
}

