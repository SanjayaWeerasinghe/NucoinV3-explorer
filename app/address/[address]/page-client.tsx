'use client';

import { ErrorCard } from '@components/common/ErrorCard';
import { LoadingCard } from '@components/common/LoadingCard';
import { TableCardBody } from '@components/common/TableCardBody';
import { useApi } from '@providers/api';
import { useCluster } from '@providers/cluster';
import { ClusterStatus } from '@utils/cluster';
import { pickClusterParams } from '@utils/url';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, ChevronRight, User, Zap } from 'react-feather';

import { Badge } from '@/app/components/shared/ui/badge';
import { Card, CardBody, CardHeader, CardTitle } from '@/app/shared/ui/Card';
import { PageContainer } from '@/app/shared/ui/page-container/PageContainer';
import { BaseTable } from '@/app/shared/ui/Table';

// ─── Types ──────────────────────────────────────────────────────────────────

type AccountInfo = {
    address: string;
    nonce: number;
    free: bigint;
    reserved: bigint;
    total: bigint;
    isValidator: boolean;
};

type TransferRow = {
    blockNumber: number;
    eventIndex: number;
    balanceEvent: string;
    invoker: { pallet: string; method: string };
    direction: 'in' | 'out' | 'minted' | 'burned';
    counterparty: string | null;
    amount: bigint;
    phase: 'auto' | number;
};

type ExtRow = {
    blockNumber: number;
    index: number;
    hash: string;
    section: string;
    method: string;
};

const PAGE_SIZES = [25, 50, 100] as const;
type PageSize = typeof PAGE_SIZES[number];

const SCAN_BATCH = 10;   // blocks fetched in parallel per scan round
const EXT_SCAN = 100;    // blocks to scan for signed extrinsics
const NUC = 10n ** 18n;

// ─── Block scanner ──────────────────────────────────────────────────────────

async function scanBlock(
    api: any,
    address: string,
    blockNumber: number,
): Promise<{ transfers: TransferRow[]; extrinsics: ExtRow[] }> {
    try {
        const hash = await api.rpc.chain.getBlockHash(blockNumber);
        if (hash.isEmpty) return { extrinsics: [], transfers: [] };

        const [{ block }, rawEvents] = await Promise.all([
            api.rpc.chain.getBlock(hash),
            api.query.system.events.at(hash),
        ]);

        // Signed extrinsics by this address
        const extrinsics: ExtRow[] = [];
        block.extrinsics.forEach((ext: any, i: number) => {
            if (ext.isSigned && ext.signer.toString() === address) {
                extrinsics.push({
                    blockNumber,
                    hash: ext.hash.toHex(),
                    index: i,
                    method: ext.method.method,
                    section: ext.method.section,
                });
            }
        });

        // Balance events involving this address
        const evArr = rawEvents as any;
        const transfers: TransferRow[] = [];

        const resolveInvoker = (evIdx: number, phaseVal: 'auto' | number) => {
            if (phaseVal === 'auto') {
                const prev = evArr[evIdx - 1];
                if (prev && prev.event.section !== 'balances' && prev.event.section !== 'system') {
                    return { pallet: prev.event.section, method: prev.event.method };
                }
                return { pallet: 'system', method: 'onInitialize' };
            }
            const ext = block.extrinsics[phaseVal as number];
            if (ext) return { pallet: ext.method.section, method: ext.method.method };
            return { pallet: 'unknown', method: 'unknown' };
        };

        evArr.forEach((record: any, evIdx: number) => {
            const { phase: evPhase, event } = record;
            const { section, method } = event;
            const isAuto = !evPhase.isApplyExtrinsic;
            const phaseVal: 'auto' | number = isAuto ? 'auto' : evPhase.asApplyExtrinsic.toNumber();

            if (section === 'balances' && method === 'Transfer') {
                const from = event.data[0].toString();
                const to   = event.data[1].toString();
                const amt  = BigInt(event.data[2].toString());
                if (from === address || to === address) {
                    transfers.push({
                        amount: amt, balanceEvent: method, blockNumber, eventIndex: evIdx,
                        counterparty: from === address ? to : from,
                        direction: from === address ? 'out' : 'in',
                        invoker: resolveInvoker(evIdx, phaseVal), phase: phaseVal,
                    });
                }
            } else if (section === 'balances' && method === 'Deposit') {
                const who = event.data[0].toString();
                const amt = BigInt(event.data[1].toString());
                if (who === address) {
                    transfers.push({
                        amount: amt, balanceEvent: method, blockNumber, eventIndex: evIdx,
                        counterparty: null, direction: 'minted',
                        invoker: resolveInvoker(evIdx, phaseVal), phase: phaseVal,
                    });
                }
            } else if (section === 'balances' && (method === 'Withdraw' || method === 'Slash')) {
                const who = event.data[0].toString();
                const amt = BigInt(event.data[1].toString());
                if (who === address) {
                    transfers.push({
                        amount: amt, balanceEvent: method, blockNumber, eventIndex: evIdx,
                        counterparty: null, direction: 'burned',
                        invoker: resolveInvoker(evIdx, phaseVal), phase: phaseVal,
                    });
                }
            }
        });

        return { extrinsics, transfers };
    } catch {
        return { extrinsics: [], transfers: [] };
    }
}

// ─── Component ──────────────────────────────────────────────────────────────

export function AddressPageClient({ address }: { address: string }) {
    const { status: clusterStatus } = useCluster();
    const { api } = useApi();
    const searchParams = useSearchParams();

    const [account, setAccount] = useState<AccountInfo | null>(null);
    const [accountError, setAccountError] = useState<string | null>(null);

    // Transfer history state
    const [transfers, setTransfers] = useState<TransferRow[]>([]);
    const [extrinsics, setExtrinsics] = useState<ExtRow[]>([]);
    const [txPage, setTxPage] = useState(0);
    const [pageSize, setPageSize] = useState<PageSize>(25);
    const [scanning, setScanning] = useState(false);
    const [scanCursor, setScanCursor] = useState<number>(-1);  // next block to scan
    const [scanComplete, setScanComplete] = useState(false);

    const apiRef = useRef<any>(null);
    const transfersRef = useRef<TransferRow[]>([]);
    const extrinsicsRef = useRef<ExtRow[]>([]);
    const scanCursorRef = useRef<number>(-1);
    const scanCompleteRef = useRef(false);
    const scanningRef = useRef(false);

    // Scan blocks downward from cursor until we have `targetCount` transfers or reach block 0
    const scanMore = useCallback(async (targetCount: number) => {
        if (scanningRef.current || scanCompleteRef.current) return;
        if (!apiRef.current) return;
        const api = apiRef.current;

        scanningRef.current = true;
        setScanning(true);

        try {
            let cursor = scanCursorRef.current;
            while (transfersRef.current.length < targetCount && cursor >= 0) {
                const batch: number[] = [];
                for (let i = 0; i < SCAN_BATCH && cursor - i >= 0; i++) batch.push(cursor - i);

                const results = await Promise.all(batch.map(n => scanBlock(api, address, n)));
                const newTransfers = results.flatMap(r => r.transfers);
                const newExtrinsics = results.flatMap(r => r.extrinsics);

                transfersRef.current = [...transfersRef.current, ...newTransfers]
                    .sort((a, b) => b.blockNumber - a.blockNumber || b.eventIndex - a.eventIndex);
                extrinsicsRef.current = [...extrinsicsRef.current, ...newExtrinsics]
                    .sort((a, b) => b.blockNumber - a.blockNumber || b.index - a.index);

                setTransfers([...transfersRef.current]);
                setExtrinsics([...extrinsicsRef.current]);

                cursor = cursor - SCAN_BATCH;
                scanCursorRef.current = cursor;
                setScanCursor(cursor);

                if (cursor < 0) {
                    scanCompleteRef.current = true;
                    setScanComplete(true);
                    break;
                }
            }
        } finally {
            scanningRef.current = false;
            setScanning(false);
        }
    }, [address]);

    const loadAccount = useCallback(async (sharedApi: any) => {
        apiRef.current = sharedApi;
        transfersRef.current = [];
        extrinsicsRef.current = [];
        scanCompleteRef.current = false;
        scanningRef.current = false;
        setTransfers([]);
        setExtrinsics([]);
        setTxPage(0);
        setScanComplete(false);
        setAccount(null);
        setAccountError(null);

        try {
            const accountData = await sharedApi.query.system.account(address);
            const { nonce, data } = accountData as any;
            const free = BigInt(data.free.toString());
            const reserved = BigInt(data.reserved.toString());

            let isValidator = false;
            try {
                const validators = await (sharedApi.query as any).aura?.authorities();
                if (validators) isValidator = validators.some((v: any) => v.toString() === address);
            } catch { /* best-effort */ }

            setAccount({ address, free, isValidator, nonce: nonce.toNumber(), reserved, total: free + reserved });

            const header = await sharedApi.rpc.chain.getHeader();
            const best = header.number.toNumber();
            scanCursorRef.current = best;
            setScanCursor(best);

            // Initial scan: fetch enough for first page
            await scanMore(25);
        } catch (err: unknown) {
            setAccountError(err instanceof Error ? err.message : 'Failed to load account');
        }
    }, [address, scanMore]);

    useEffect(() => {
        if (api) loadAccount(api);
    }, [api, loadAccount]);

    // When navigating to a page that needs more data, scan more
    const navigateTx = useCallback((newPage: number, size: PageSize = pageSize) => {
        setTxPage(newPage);
        const needed = (newPage + 1) * size;
        if (transfers.length < needed && !scanComplete && !scanning) {
            scanMore(needed);
        }
    }, [pageSize, transfers.length, scanComplete, scanning, scanMore]);

    if (clusterStatus === ClusterStatus.Failure)
        return <PageContainer variant="pulled-up"><ErrorCard text="RPC not responding." /></PageContainer>;
    if (!account && !accountError)
        return <PageContainer variant="pulled-up"><LoadingCard message="Loading account…" /></PageContainer>;
    if (accountError)
        return <PageContainer variant="pulled-up"><ErrorCard text={accountError} retry={() => api && loadAccount(api)} /></PageContainer>;
    if (!account) return null;

    const isDnc = (s: string) => s === 'digitalNotarizedContract' || s === 'digital_notarized_contract';

    // Transfer pagination
    const txStart = txPage * pageSize;
    const txEnd   = txStart + pageSize;
    const pageTxs = transfers.slice(txStart, txEnd);
    const isFirstTxPage = txPage === 0;
    const isLastTxPage  = txEnd >= transfers.length && (scanComplete || scanning);
    const hasMoreToScan = !scanComplete && transfers.length < txEnd;

    return (
        <PageContainer variant="pulled-up">
            {/* Header */}
            <div className="e-mb-8">
                <div className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-py-6">
                    <h6 className="e-uppercase e-tracking-[0.08em] e-text-dk-gray-700">Account</h6>
                    <h2 className="e-mb-0 e-break-all e-text-xl e-font-mono e-flex e-items-center e-gap-3">
                        <User size={18} className="e-shrink-0 e-text-accent-700" />
                        {account.address}
                        {account.isValidator && (
                            <Badge className="e-bg-accent-700 e-text-white e-text-xs e-shrink-0">Validator</Badge>
                        )}
                    </h2>
                </div>
            </div>

            {/* Overview */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">Overview</CardTitle>
                </CardHeader>
                <TableCardBody>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Address</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-break-all e-text-xs">{account.address}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Free Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{formatNuc(account.free)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Reserved Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{formatNuc(account.reserved)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Total Balance</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono e-font-bold">{formatNuc(account.total)}</BaseTable.Cell>
                    </BaseTable.Row>
                    <BaseTable.Row>
                        <BaseTable.Cell className="e-w-full">Nonce</BaseTable.Cell>
                        <BaseTable.Cell className="e-text-right e-font-mono">{account.nonce}</BaseTable.Cell>
                    </BaseTable.Row>
                </TableCardBody>
            </Card>

            {/* Transfer History — paginated */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <div className="e-flex e-items-center e-justify-between e-flex-wrap e-gap-3">
                        <CardTitle as="h3" ui="dashkit">
                            Transfer History
                            {scanning && (
                                <span className="e-ml-2 e-text-xs e-text-dk-gray-700 e-font-normal e-animate-pulse">
                                    scanning…
                                </span>
                            )}
                        </CardTitle>
                        <div className="e-flex e-items-center e-gap-2 e-text-xs e-text-dk-gray-700">
                            <span>Per page:</span>
                            {PAGE_SIZES.map(s => (
                                <button key={s}
                                    onClick={() => { setPageSize(s); navigateTx(0, s); }}
                                    disabled={scanning}
                                    className={`e-px-3 e-py-1 e-rounded e-text-xs e-font-mono e-transition-colors disabled:e-opacity-50 ${
                                        pageSize === s ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-gray-700 hover:e-text-dk-white'
                                    }`}
                                >{s}</button>
                            ))}
                        </div>
                    </div>
                </CardHeader>

                {pageTxs.length === 0 && scanning ? (
                    <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700 e-animate-pulse">
                        Scanning blocks for transfers…
                    </CardBody>
                ) : pageTxs.length === 0 ? (
                    <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">
                        No transfers found{scanComplete ? '' : ' yet'}
                    </CardBody>
                ) : (
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Type</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Invoked By</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Counterparty</th>
                                    <th className="e-px-4 e-py-2 e-font-medium e-text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pageTxs.map(t => {
                                    const eventPath = pickClusterParams(`/event/${t.blockNumber}/${t.eventIndex}`, searchParams ?? undefined);
                                    const cpPath = t.counterparty
                                        ? pickClusterParams(`/address/${t.counterparty}`, searchParams ?? undefined)
                                        : null;
                                    return (
                                        <tr key={`${t.blockNumber}-${t.eventIndex}`}
                                            className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
                                            <td className="e-px-4 e-py-3 e-font-mono">
                                                <Link href={eventPath} className="e-text-accent-700 hover:e-text-accent-500">
                                                    #{t.blockNumber.toLocaleString()}
                                                </Link>
                                                {t.phase === 'auto' && (
                                                    <Zap size={11} className="e-inline e-ml-1 e-text-yellow-400" title="Automatic — on_initialize" />
                                                )}
                                            </td>
                                            <td className="e-px-4 e-py-3">
                                                {t.direction === 'in'     && <span className="e-flex e-items-center e-gap-1 e-text-green-400"><ArrowDownLeft size={14} /> IN</span>}
                                                {t.direction === 'out'    && <span className="e-flex e-items-center e-gap-1 e-text-red-400"><ArrowUpRight size={14} /> OUT</span>}
                                                {t.direction === 'minted' && <span className="e-flex e-items-center e-gap-1 e-text-accent-700"><Zap size={14} /> MINT</span>}
                                                {t.direction === 'burned' && <span className="e-flex e-items-center e-gap-1 e-text-dk-gray-700"><ArrowUpRight size={14} /> BURN</span>}
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                                                <span className="e-bg-dk-gray-800 e-rounded e-px-1.5 e-py-0.5 e-text-dk-white">{t.invoker.pallet}</span>
                                                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                                <span className="e-text-dk-white">{t.invoker.method}</span>
                                                {t.phase === 'auto' && <span className="e-ml-1 e-text-dk-gray-700 e-text-[10px]">(auto)</span>}
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs">
                                                {cpPath && t.counterparty ? (
                                                    <Link href={cpPath} className="e-text-accent-700 hover:e-text-accent-500 e-break-all">
                                                        {t.counterparty.slice(0, 8)}…{t.counterparty.slice(-6)}
                                                    </Link>
                                                ) : (
                                                    <span className="e-text-dk-gray-700">
                                                        {t.direction === 'minted' ? '(coinissuance)' : '(protocol)'}
                                                    </span>
                                                )}
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-right e-font-medium">
                                                <span className={t.direction === 'in' || t.direction === 'minted' ? 'e-text-green-400' : 'e-text-red-400'}>
                                                    {t.direction === 'out' || t.direction === 'burned' ? '−' : '+'}
                                                    {formatNuc(t.amount)}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Pagination footer */}
                <div className="e-px-4 e-py-3 e-border-0 e-border-t e-border-solid e-border-dk-gray-700-dark e-flex e-items-center e-justify-between">
                    <button
                        onClick={() => navigateTx(txPage - 1)}
                        disabled={isFirstTxPage || scanning}
                        className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                    >
                        <ChevronLeft size={14} /> Newer
                    </button>

                    <span className="e-text-xs e-text-dk-gray-700">
                        {transfers.length === 0
                            ? 'No transfers yet'
                            : `Showing ${txStart + 1}–${Math.min(txEnd, transfers.length)} of ${transfers.length}${scanComplete ? '' : '+'}`
                        }
                        {!scanComplete && (
                            <span className="e-ml-2 e-text-dk-gray-700">
                                (scanned to block #{Math.max(0, scanCursor).toLocaleString()})
                            </span>
                        )}
                    </span>

                    <button
                        onClick={() => navigateTx(txPage + 1)}
                        disabled={(isLastTxPage && !hasMoreToScan) || scanning}
                        className="e-flex e-items-center e-gap-1 e-px-3 e-py-1.5 e-rounded e-bg-dk-gray-800 hover:e-bg-dk-gray-700 e-text-dk-white e-text-sm e-transition-colors disabled:e-opacity-30 disabled:e-cursor-not-allowed"
                    >
                        Older <ChevronRight size={14} />
                    </button>
                </div>
            </Card>

            {/* Signed Extrinsics */}
            <Card ui="dashkit" className="e-mb-6">
                <CardHeader ui="dashkit">
                    <CardTitle as="h3" ui="dashkit">
                        Signed Extrinsics
                        {scanning && <span className="e-ml-2 e-text-xs e-font-normal e-text-dk-gray-700 e-animate-pulse">scanning…</span>}
                    </CardTitle>
                </CardHeader>
                {extrinsics.length === 0 ? (
                    <CardBody ui="dashkit" className="e-text-center e-text-dk-gray-700">
                        {scanning ? 'Scanning…' : 'No signed extrinsics found'}
                    </CardBody>
                ) : (
                    <div className="e-overflow-x-auto">
                        <table className="e-w-full e-text-sm">
                            <thead>
                                <tr className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark e-text-left e-text-dk-gray-700">
                                    <th className="e-px-4 e-py-2 e-font-medium">Index</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Block</th>
                                    <th className="e-px-4 e-py-2 e-font-medium">Pallet · Call</th>
                                    <th className="e-px-4 e-py-2 e-font-medium e-hidden md:e-table-cell">Hash</th>
                                </tr>
                            </thead>
                            <tbody>
                                {extrinsics.map(ext => {
                                    const isNra = isDnc(ext.section);
                                    const txPath = pickClusterParams(`/tx/${ext.hash}`, searchParams ?? undefined, new URLSearchParams({ block: String(ext.blockNumber) }));
                                    const blockPath = pickClusterParams(`/block/${ext.blockNumber}`, searchParams ?? undefined);
                                    return (
                                        <tr key={`${ext.blockNumber}-${ext.index}`}
                                            className="e-border-0 e-border-b e-border-solid e-border-dk-gray-700-dark hover:e-bg-dk-gray-800">
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-text-dk-gray-700">{ext.blockNumber}-{ext.index}</td>
                                            <td className="e-px-4 e-py-3 e-font-mono">
                                                <Link href={blockPath} className="e-text-accent-700 hover:e-text-accent-500">#{ext.blockNumber.toLocaleString()}</Link>
                                            </td>
                                            <td className="e-px-4 e-py-3">
                                                <span className={`e-font-mono e-text-xs e-rounded e-px-1.5 e-py-0.5 ${isNra ? 'e-bg-accent-700 e-text-dk-white' : 'e-bg-dk-gray-800 e-text-dk-white'}`}>{ext.section}</span>
                                                <span className="e-mx-1 e-text-dk-gray-700">·</span>
                                                <span className="e-font-mono e-text-xs e-text-dk-white">{ext.method}</span>
                                            </td>
                                            <td className="e-px-4 e-py-3 e-font-mono e-text-xs e-hidden md:e-table-cell">
                                                <Link href={txPath} className="e-text-accent-700 hover:e-text-accent-500">{ext.hash.slice(0, 10)}…{ext.hash.slice(-8)}</Link>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>
        </PageContainer>
    );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatNuc(planck: bigint): string {
    if (planck === 0n) return '0 NUC';
    const whole = planck / NUC;
    const frac  = planck % NUC;
    if (frac === 0n) return `${whole.toLocaleString()} NUC`;
    const fracStr = frac.toString().padStart(18, '0').slice(0, 4).replace(/0+$/, '');
    return `${whole.toLocaleString()}.${fracStr} NUC`;
}
