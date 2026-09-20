import { Pool } from 'pg';

// Server-only: reads from the chain indexer's Postgres DB (see
// /root/chain-indexer) via a read-only role. Never import this from a
// 'use client' component — it will fail at build time since `pg` requires
// Node.js APIs the browser doesn't have.
let pool: Pool | undefined;

function getPool(): Pool {
    if (!pool) {
        const connectionString = process.env.INDEXER_DATABASE_URL;
        if (!connectionString) {
            throw new Error('INDEXER_DATABASE_URL is not set');
        }
        pool = new Pool({ connectionString, max: 10 });
    }
    return pool;
}

export type IndexedExtrinsic = {
    blockNumber: number;
    extIndex: number;
    extHash: string;
    section: string;
    method: string;
    isSigned: boolean;
    signer: string | null;
    success: boolean | null;
    timestamp: string | null;
};

export type ExtrinsicsCursor = { blockNumber: number; extIndex: number } | null;

export type ExtrinsicsPage = {
    rows: IndexedExtrinsic[];
    /** Pass as `cursor` to fetch the next (older) page; null when this is the last page. */
    nextCursor: ExtrinsicsCursor;
    /** Whether the indexer currently has any rows at all for this filter (distinguishes "no more pages" from "never indexed"). */
    hasAnyRows: boolean;
};

// Keyset (cursor) pagination — ordered newest-first — rather than OFFSET, so
// paging deep into history stays fast regardless of how far back you go.
export async function queryExtrinsics(opts: {
    section?: string;
    signer?: string;
    cursor?: ExtrinsicsCursor;
    pageSize: number;
}): Promise<ExtrinsicsPage> {
    const { section, signer, cursor, pageSize } = opts;
    const db = getPool();

    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (section) {
        params.push(section);
        whereClauses.push(`section = $${params.length}`);
    }
    if (signer) {
        params.push(signer);
        whereClauses.push(`signer = $${params.length}`);
    }
    if (cursor) {
        params.push(cursor.blockNumber, cursor.extIndex);
        whereClauses.push(`(block_number, ext_index) < ($${params.length - 1}, $${params.length})`);
    }

    const where = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
    params.push(pageSize + 1); // fetch one extra to know if there's a next page

    const { rows } = await db.query(
        `SELECT block_number, ext_index, ext_hash, section, method, is_signed, signer, success, "timestamp"
         FROM extrinsics
         ${where}
         ORDER BY block_number DESC, ext_index DESC
         LIMIT $${params.length}`,
        params,
    );

    const hasMore = rows.length > pageSize;
    const pageRows = (hasMore ? rows.slice(0, pageSize) : rows).map(r => ({
        blockNumber: Number(r.block_number),
        extIndex: r.ext_index,
        extHash: r.ext_hash,
        section: r.section,
        method: r.method,
        isSigned: r.is_signed,
        signer: r.signer,
        success: r.success,
        timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : null,
    }));

    const last = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && last ? { blockNumber: last.blockNumber, extIndex: last.extIndex } : null;

    let hasAnyRows = pageRows.length > 0;
    if (!hasAnyRows && cursor) {
        // Empty page could mean "ran out" mid-history OR "this filter has
        // never matched anything" — only relevant to distinguish on page 1,
        // where the caller already knows the answer either way.
        hasAnyRows = true;
    } else if (!hasAnyRows) {
        const existsParams: unknown[] = [];
        const existsClauses: string[] = [];
        if (section) { existsParams.push(section); existsClauses.push(`section = $${existsParams.length}`); }
        if (signer) { existsParams.push(signer); existsClauses.push(`signer = $${existsParams.length}`); }
        const { rows: countRows } = await db.query(
            `SELECT 1 FROM extrinsics ${existsClauses.length ? `WHERE ${existsClauses.join(' AND ')}` : ''} LIMIT 1`,
            existsParams,
        );
        hasAnyRows = countRows.length > 0;
    }

    return { rows: pageRows, nextCursor, hasAnyRows };
}

export type IndexedBlock = {
    number: number;
    hash: string;
    timestamp: string | null;
    extrinsicsCount: number;
    author: string | null;
};

export type BlocksCursor = number | null;

export type BlocksPage = {
    rows: IndexedBlock[];
    nextCursor: BlocksCursor;
};

// Blocks are dense (every number in range exists), so a plain block_number
// cursor is enough — no composite key needed like extrinsics/events.
export async function queryBlocks(opts: { cursor?: BlocksCursor; pageSize: number }): Promise<BlocksPage> {
    const { cursor, pageSize } = opts;
    const db = getPool();

    const params: unknown[] = [];
    let where = '';
    if (cursor != null) {
        params.push(cursor);
        where = `WHERE block_number < $${params.length}`;
    }
    params.push(pageSize + 1);

    const { rows } = await db.query(
        `SELECT block_number, block_hash, "timestamp", extrinsics_count, author
         FROM blocks
         ${where}
         ORDER BY block_number DESC
         LIMIT $${params.length}`,
        params,
    );

    const hasMore = rows.length > pageSize;
    const pageRows = (hasMore ? rows.slice(0, pageSize) : rows).map(r => ({
        number: Number(r.block_number),
        hash: r.block_hash,
        timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : null,
        extrinsicsCount: r.extrinsics_count,
        author: r.author,
    }));

    const last = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && last ? last.number : null;

    return { rows: pageRows, nextCursor };
}

export type TransferDirection = 'in' | 'out' | 'minted' | 'burned';

export type IndexedTransfer = {
    blockNumber: number;
    eventIndex: number;
    method: string;
    direction: TransferDirection;
    counterparty: string | null;
    amount: string;
    invokedAuto: boolean;
    invokerSection: string;
    invokerMethod: string;
    timestamp: string | null;
};

export type TransfersCursor = { blockNumber: number; eventIndex: number } | null;

export type TransfersPage = {
    rows: IndexedTransfer[];
    nextCursor: TransfersCursor;
};

// balances.Transfer's `data` is [from, to, amount]; Deposit/Withdraw/Slash's
// is [who, amount] — see the idx_events_balances_addr* expression indexes in
// schema.sql, which this query's WHERE clause is shaped to use.
export async function queryAccountTransfers(opts: {
    address: string;
    cursor?: TransfersCursor;
    pageSize: number;
}): Promise<TransfersPage> {
    const { address, cursor, pageSize } = opts;
    const db = getPool();

    const params: unknown[] = [address, address];
    let cursorClause = '';
    if (cursor) {
        params.push(cursor.blockNumber, cursor.eventIndex);
        cursorClause = `AND (block_number, event_index) < ($${params.length - 1}, $${params.length})`;
    }
    params.push(pageSize + 1);

    const { rows } = await db.query(
        `SELECT block_number, event_index, ext_index, method, data, "timestamp"
         FROM events
         WHERE section = 'balances'
           AND method IN ('Transfer', 'Deposit', 'Withdraw', 'Slash')
           AND ((data->>0) = $1 OR (method = 'Transfer' AND (data->>1) = $2))
           ${cursorClause}
         ORDER BY block_number DESC, event_index DESC
         LIMIT $${params.length}`,
        params,
    );

    const hasMore = rows.length > pageSize;
    const matched = hasMore ? rows.slice(0, pageSize) : rows;

    // Resolve each row's "invoker" (the pallet call that triggered it):
    // directly via its extrinsic when ext_index is set, or — for automatic
    // events (ext_index NULL, e.g. per-block reward minting) — by looking at
    // the immediately preceding event in the same block, same as the
    // original live-scanning implementation did.
    const extKeys = matched.filter(r => r.ext_index != null).map(r => [r.block_number, r.ext_index]);
    const prevEventKeys = matched.filter(r => r.ext_index == null).map(r => [r.block_number, r.event_index - 1]);

    // Batch-fetch by a set of (block_number, x_index) pairs via a VALUES
    // list join — Postgres has no direct `= ANY(...)` form for row tuples,
    // this is the standard way to do a parameterized "IN (pairs)" lookup.
    function tuplePairsSql(pairs: unknown[][], paramOffset: number): { sql: string; values: unknown[] } {
        const values: unknown[] = [];
        const tuples = pairs.map((pair, i) => {
            const a = paramOffset + i * 2 + 1;
            const b = paramOffset + i * 2 + 2;
            values.push(...pair);
            return `($${a}::bigint, $${b}::int)`;
        });
        return { sql: tuples.join(', '), values };
    }

    const extMap = new Map<string, { section: string; method: string }>();
    if (extKeys.length > 0) {
        const { sql, values } = tuplePairsSql(extKeys, 0);
        const { rows: extRows } = await db.query(
            `SELECT e.block_number, e.ext_index, e.section, e.method
             FROM extrinsics e
             JOIN (VALUES ${sql}) AS k(block_number, ext_index)
               ON e.block_number = k.block_number AND e.ext_index = k.ext_index`,
            values,
        );
        for (const r of extRows) extMap.set(`${r.block_number}-${r.ext_index}`, { section: r.section, method: r.method });
    }

    const prevEventMap = new Map<string, { section: string; method: string }>();
    if (prevEventKeys.length > 0) {
        const { sql, values } = tuplePairsSql(prevEventKeys, 0);
        const { rows: prevRows } = await db.query(
            `SELECT e.block_number, e.event_index, e.section, e.method
             FROM events e
             JOIN (VALUES ${sql}) AS k(block_number, event_index)
               ON e.block_number = k.block_number AND e.event_index = k.event_index`,
            values,
        );
        for (const r of prevRows) prevEventMap.set(`${r.block_number}-${r.event_index}`, { section: r.section, method: r.method });
    }

    const pageRows: IndexedTransfer[] = matched.map(r => {
        const data = r.data as unknown[];
        const isTransfer = r.method === 'Transfer';
        const who0 = String(data[0]);
        const who1 = isTransfer ? String(data[1]) : null;
        const amount = String(isTransfer ? data[2] : data[1]);

        let direction: TransferDirection;
        let counterparty: string | null;
        if (isTransfer) {
            direction = who0 === address ? 'out' : 'in';
            counterparty = who0 === address ? who1 : who0;
        } else if (r.method === 'Deposit') {
            direction = 'minted';
            counterparty = null;
        } else {
            direction = 'burned';
            counterparty = null;
        }

        const invokedAuto = r.ext_index == null;
        let invoker = invokedAuto
            ? prevEventMap.get(`${r.block_number}-${r.event_index - 1}`)
            : extMap.get(`${r.block_number}-${r.ext_index}`);
        // The original scanner only trusts the "previous event" as the
        // invoker when it's from neither balances nor system (otherwise it's
        // just another fee/transfer bookkeeping event, not the real cause).
        if (invokedAuto && invoker && (invoker.section === 'balances' || invoker.section === 'system')) {
            invoker = undefined;
        }
        if (!invoker) invoker = { section: 'system', method: 'onInitialize' };

        return {
            blockNumber: Number(r.block_number),
            eventIndex: r.event_index,
            method: r.method,
            direction,
            counterparty,
            amount,
            invokedAuto,
            invokerSection: invoker.section,
            invokerMethod: invoker.method,
            timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : null,
        };
    });

    const last = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && last ? { blockNumber: last.blockNumber, eventIndex: last.eventIndex } : null;

    return { rows: pageRows, nextCursor };
}

export type AccountHistoryEntry = {
    blockNumber: number;
    timestamp: string | null;
    /** 'extrinsic' = this account signed the call; 'transfer' = a balance movement it didn't itself sign for (received funds, a mint/reward, a slash, or a burn). */
    kind: 'extrinsic' | 'transfer';
    /** The pallet call responsible: the signed extrinsic itself for kind 'extrinsic', or whichever extrinsic/inherent triggered the balance event for kind 'transfer' (falls back to system.onInitialize for automatic events like per-block rewards). */
    section: string;
    method: string;
    extIndex: number | null;
    extHash: string | null;
    /** Only meaningful for kind 'extrinsic'. */
    success: boolean | null;
    /** Present when this entry involved a balance movement — either because
     * kind is 'transfer', or because a self-signed extrinsic (kind
     * 'extrinsic') also emitted a balances.Transfer touching this account
     * (e.g. balances.transferKeepAlive), enriched onto the same row instead
     * of appearing as a separate entry. */
    transfer: {
        direction: 'in' | 'out' | 'minted' | 'burned';
        counterparty: string | null;
        amount: string;
    } | null;
};

export type AccountHistoryCursor = { blockNumber: number; position: number; kind: 'extrinsic' | 'transfer' } | null;

export type AccountHistoryPage = {
    rows: AccountHistoryEntry[];
    nextCursor: AccountHistoryCursor;
};

// Unified, deduplicated account activity feed: every extrinsic this account
// signed (enriched with transfer info when that same extrinsic moved its
// balance) UNION every balance-changing event touching this account that it
// did NOT itself sign for (received transfers, mint/reward deposits,
// slashes, or burns triggered by someone/something else). This avoids the
// double-entry you'd get from naively combining "my extrinsics" with "my
// balance events" (a self-signed transfer would otherwise show up twice).
//
// Ordering note: `position` is the extrinsic index for 'extrinsic' rows, and
// COALESCE(triggering extrinsic's ext_index, -1) for 'transfer' rows — this
// keeps same-block entries in a sensible order (inherents/automatic events
// before user extrinsics) without needing to compare unrelated index spaces
// (ext_index vs event_index) directly.
export async function queryAccountHistory(opts: {
    address: string;
    cursor?: AccountHistoryCursor;
    /** Offset-style paging (0-based), for external callers that expect a
     * page-index/page-size API rather than a cursor. Mutually exclusive with
     * `cursor` — the route rejects requests that pass both, since combining
     * an OFFSET with a keyset predicate doesn't mean anything coherent. Costs
     * more as `pageIndex` grows (Postgres still has to walk and discard every
     * earlier row), unlike `cursor`, so `cursor` stays the recommended path
     * for our own explorer/indexer-aware clients. */
    pageIndex?: number;
    pageSize: number;
}): Promise<AccountHistoryPage> {
    const { address, cursor, pageIndex, pageSize } = opts;
    const db = getPool();

    const params: unknown[] = [address];
    let cursorClause = '';
    if (cursor) {
        params.push(cursor.blockNumber, cursor.position, cursor.kind);
        cursorClause = `WHERE (block_number, position, kind) < ($2, $3, $4)`;
    }
    params.push(pageSize + 1);
    const limitParamIndex = params.length;
    let offsetClause = '';
    if (pageIndex != null && pageIndex > 0) {
        params.push(pageIndex * pageSize);
        offsetClause = `OFFSET $${params.length}`;
    }

    const { rows } = await db.query(
        `WITH my_extrinsics AS (
            SELECT
                ex.block_number, ex.ext_index AS position, 'extrinsic'::text AS kind,
                ex.section, ex.method, ex.ext_index, ex.ext_hash, ex.success, ex."timestamp",
                t.data AS transfer_data,
                (CASE WHEN t.data IS NOT NULL THEN 'Transfer' ELSE NULL END) AS transfer_method
            FROM extrinsics ex
            LEFT JOIN LATERAL (
                SELECT data FROM events
                WHERE block_number = ex.block_number AND ext_index = ex.ext_index
                  AND section = 'balances' AND method = 'Transfer'
                  AND ((data->>0) = $1 OR (data->>1) = $1)
                LIMIT 1
            ) t ON true
            WHERE ex.signer = $1
        ), other_transfers AS (
            SELECT
                ev.block_number, COALESCE(ext.ext_index, -1) AS position, 'transfer'::text AS kind,
                COALESCE(ext.section, 'system') AS section, COALESCE(ext.method, 'onInitialize') AS method,
                ext.ext_index, ext.ext_hash, NULL::boolean AS success, ev."timestamp",
                ev.data AS transfer_data,
                ev.method AS transfer_method
            FROM events ev
            LEFT JOIN extrinsics ext ON ext.block_number = ev.block_number AND ext.ext_index = ev.ext_index
            WHERE ev.section = 'balances' AND ev.method IN ('Transfer', 'Deposit', 'Withdraw', 'Slash')
              AND ((ev.data->>0) = $1 OR (ev.method = 'Transfer' AND (ev.data->>1) = $1))
              AND (ext.signer IS DISTINCT FROM $1)
        )
        SELECT * FROM (SELECT * FROM my_extrinsics UNION ALL SELECT * FROM other_transfers) combined
        ${cursorClause}
        ORDER BY block_number DESC, position DESC, kind DESC
        LIMIT $${limitParamIndex}
        ${offsetClause}`,
        params,
    );

    const hasMore = rows.length > pageSize;
    const pageRows: AccountHistoryEntry[] = (hasMore ? rows.slice(0, pageSize) : rows).map(r => {
        let transfer: AccountHistoryEntry['transfer'] = null;
        if (r.transfer_data != null) {
            const data = r.transfer_data as unknown[];
            const method = r.transfer_method;
            const isTransfer = method === 'Transfer';
            const who0 = String(data[0]);
            const who1 = isTransfer ? String(data[1]) : null;
            const amount = String(isTransfer ? data[2] : data[1]);
            if (isTransfer) {
                transfer = { direction: who0 === address ? 'out' : 'in', counterparty: who0 === address ? who1 : who0, amount };
            } else if (method === 'Deposit') {
                transfer = { direction: 'minted', counterparty: null, amount };
            } else {
                transfer = { direction: 'burned', counterparty: null, amount };
            }
        }

        return {
            blockNumber: Number(r.block_number),
            timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : null,
            kind: r.kind,
            section: r.section,
            method: r.method,
            extIndex: r.ext_index,
            extHash: r.ext_hash,
            success: r.success,
            transfer,
        };
    });

    const last = rows[pageRows.length - 1];
    const nextCursor = hasMore && last ? { blockNumber: Number(last.block_number), position: last.position, kind: last.kind } : null;

    return { rows: pageRows, nextCursor };
}

// ─── Landing-page chain stats ───────────────────────────────────────────────
//
// Everything the old client-side provider had to open a websocket and wait
// for live blocks to trickle in to compute — best/finalized block, avg block
// time, extrinsics/s history — is already sitting in the indexed tables and
// answerable instantly. Only total supply and spec_version are genuine
// point-in-time chain state (see chain_stats, refreshed by the indexer on
// every live block) rather than derivable from block/extrinsic history.

const NUC_BLOCKS_PER_SESSION = 600;
const NUC_AURA_BLOCK_TIME_MS = 6000;
const PERF_HISTORY_LENGTH = 30;

export type ChainStats = {
    chainName: string | null;
    specVersion: number | null;
    tokenDecimals: number | null;
    tokenSymbol: string | null;
    totalSupply: string | null; // decimal string — u128 exceeds JS safe integer range
    bestBlock: number;
    finalizedBlock: number;
    blockTime: string | null; // ISO timestamp of the latest indexed block
    avgSlotTimeRecentMs: number;
    avgSlotTimeTargetMs: number;
    session: number;
    slotIndex: number;
    slotsInEpoch: number;
    transactionCount: number; // total extrinsics ever indexed, from genesis
    avgTps: number | null;
    historyMaxTps: number;
    perfHistory: {
        short: (number | null)[];
        medium: (number | null)[];
        long: (number | null)[];
    };
};

function downsample(series: number[], factor: number): number[] {
    return series.reduce((result: number[], num: number, i: number) => {
        const idx = Math.floor(i / factor);
        if (result.length < idx + 1) result.push(0);
        const mean = result[idx];
        result[idx] = mean + (num - mean) / ((i % factor) + 1);
        return result;
    }, []);
}

function round(series: number[]): number[] {
    return series.map(n => Math.round(n));
}

export async function queryChainStats(): Promise<ChainStats> {
    const db = getPool();

    const [{ rows: statRows }, { rows: countRows }, { rows: blockRows }] = await Promise.all([
        db.query(`SELECT chain_name, token_decimals, token_symbol, spec_version, total_supply FROM chain_stats WHERE id = true`),
        db.query(`SELECT count(*) AS n FROM extrinsics`),
        // Newest first, matching the order the old client kept its rolling
        // sample window in — `samples[0]` is always the most recent block.
        db.query(`SELECT block_number, "timestamp", extrinsics_count FROM blocks ORDER BY block_number DESC LIMIT ${PERF_HISTORY_LENGTH + 1}`),
    ]);

    const stat = statRows[0];
    const samples = blockRows.map(r => ({
        blockNumber: Number(r.block_number),
        blockTime: r.timestamp ? new Date(r.timestamp).getTime() : 0,
        extrinsicCount: r.extrinsics_count as number,
    }));

    const bestBlock = samples[0]?.blockNumber ?? 0;

    let avgSlotTimeRecentMs = NUC_AURA_BLOCK_TIME_MS;
    if (samples.length >= 2) {
        const span = Math.min(5, samples.length - 1);
        const dt = samples[0].blockTime - samples[span].blockTime;
        if (dt > 0 && span > 0) avgSlotTimeRecentMs = dt / span;
    }

    const epsSeries: number[] = [];
    for (let i = 1; i < samples.length; i++) {
        const dt = samples[i - 1].blockTime - samples[i].blockTime;
        const extrinsics = samples[i - 1].extrinsicCount;
        if (dt > 0) epsSeries.push(extrinsics / (dt / 1000));
    }
    const short = epsSeries.slice(0, 30).reverse();
    const medium = downsample(short, 4);
    const long = downsample(medium, 3);
    const perfHistory = {
        long: round(long.slice(0, 30)),
        medium: round(medium.slice(0, 30)),
        short: round(short.slice(0, 30)),
    };
    const avgTps = short.length > 0 ? short[short.length - 1] : null;
    const historyMaxTps = Math.max(...short, ...medium, ...long, 0);

    return {
        chainName: stat?.chain_name ?? null,
        specVersion: stat?.spec_version ?? null,
        tokenDecimals: stat?.token_decimals ?? null,
        tokenSymbol: stat?.token_symbol ?? null,
        totalSupply: stat?.total_supply != null ? String(stat.total_supply) : null,
        bestBlock,
        finalizedBlock: bestBlock, // this chain only indexes finalized blocks, so these coincide
        blockTime: samples[0]?.blockTime ? new Date(samples[0].blockTime).toISOString() : null,
        avgSlotTimeRecentMs,
        avgSlotTimeTargetMs: NUC_AURA_BLOCK_TIME_MS,
        session: Math.floor(bestBlock / NUC_BLOCKS_PER_SESSION),
        slotIndex: bestBlock % NUC_BLOCKS_PER_SESSION,
        slotsInEpoch: NUC_BLOCKS_PER_SESSION,
        transactionCount: Number(countRows[0].n),
        avgTps,
        historyMaxTps,
        perfHistory,
    };
}

export async function getIndexerStatus(): Promise<{
    lowWatermark: number;
    highWatermark: number;
    topWatermark: number;
    blocksIndexed: number;
}> {
    const db = getPool();
    const { rows } = await db.query(
        `SELECT
            (SELECT low_watermark FROM sync_state WHERE id = true) AS low_watermark,
            (SELECT high_watermark FROM sync_state WHERE id = true) AS high_watermark,
            (SELECT top_watermark FROM sync_state WHERE id = true) AS top_watermark,
            (SELECT count(*) FROM blocks) AS blocks_indexed`,
    );
    return {
        lowWatermark: Number(rows[0].low_watermark),
        highWatermark: Number(rows[0].high_watermark),
        topWatermark: Number(rows[0].top_watermark),
        blocksIndexed: Number(rows[0].blocks_indexed),
    };
}
