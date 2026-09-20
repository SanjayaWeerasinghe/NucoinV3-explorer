import { NextResponse } from 'next/server';

import { queryAccountHistory, type AccountHistoryCursor } from '@/app/shared/lib/indexer-db';

const MAX_PAGE_SIZE = 200;

// Public, read-only endpoint over indexed chain data — no auth, no session
// state — so it's safe to open up to any origin (e.g. nuc-platform or other
// tools calling this cross-origin).
const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
    return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request, { params }: { params: Promise<{ address: string }> }) {
    const { address } = await params;
    const { searchParams } = new URL(request.url);

    if (!address || address.length < 40 || address.length > 60) {
        return NextResponse.json(
            { error: 'Invalid address' },
            { status: 400, headers: CORS_HEADERS },
        );
    }

    const pageSizeParam = Number(searchParams.get('pageSize'));
    const pageSize = Number.isFinite(pageSizeParam) && pageSizeParam > 0
        ? Math.min(pageSizeParam, MAX_PAGE_SIZE)
        : 25;

    // Opaque cursor — pass back exactly what `nextCursor` gave you.
    // Encoded as base64 JSON rather than separate params since it carries
    // three fields (block number, position, entry kind).
    let cursor: AccountHistoryCursor = null;
    const cursorParam = searchParams.get('cursor');
    if (cursorParam) {
        try {
            const decoded = JSON.parse(Buffer.from(cursorParam, 'base64').toString('utf8'));
            if (
                typeof decoded.blockNumber === 'number'
                && typeof decoded.position === 'number'
                && (decoded.kind === 'extrinsic' || decoded.kind === 'transfer')
            ) {
                cursor = decoded;
            } else {
                throw new Error('malformed cursor');
            }
        } catch {
            return NextResponse.json(
                { error: 'Invalid cursor' },
                { status: 400, headers: CORS_HEADERS },
            );
        }
    }

    // Offset-style paging for external callers that expect a plain
    // page-index API rather than a cursor. Mutually exclusive with `cursor`
    // — pick one paging style per request, never both at once.
    let pageIndex: number | undefined;
    const pageIndexParam = searchParams.get('pageIndex');
    if (pageIndexParam !== null) {
        if (cursorParam) {
            return NextResponse.json(
                { error: 'Provide either cursor or pageIndex, not both' },
                { status: 400, headers: CORS_HEADERS },
            );
        }
        const parsed = Number(pageIndexParam);
        if (!Number.isInteger(parsed) || parsed < 0) {
            return NextResponse.json(
                { error: 'Invalid pageIndex' },
                { status: 400, headers: CORS_HEADERS },
            );
        }
        pageIndex = parsed;
    }

    try {
        const page = await queryAccountHistory({ address, cursor, pageIndex, pageSize });
        const nextCursor = page.nextCursor
            ? Buffer.from(JSON.stringify(page.nextCursor)).toString('base64')
            : null;
        return NextResponse.json(
            { rows: page.rows, nextCursor },
            { headers: CORS_HEADERS },
        );
    } catch (err) {
        console.error('GET /api/account/[address]/history failed:', err);
        return NextResponse.json(
            { error: 'Failed to query account history' },
            { status: 500, headers: CORS_HEADERS },
        );
    }
}
