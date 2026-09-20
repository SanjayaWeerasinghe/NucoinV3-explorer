import { NextResponse } from 'next/server';

import { queryAccountTransfers } from '@/app/shared/lib/indexer-db';

const MAX_PAGE_SIZE = 200;

// Public, read-only endpoint over indexed chain data — no auth, no session
// state — so open to any origin, same as /api/account/[address]/history.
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

    const pageSizeParam = Number(searchParams.get('pageSize'));
    const pageSize = Number.isFinite(pageSizeParam) && pageSizeParam > 0
        ? Math.min(pageSizeParam, MAX_PAGE_SIZE)
        : 25;

    const cursorBlock = searchParams.get('cursorBlock');
    const cursorEvent = searchParams.get('cursorEvent');
    const cursor = cursorBlock !== null && cursorEvent !== null
        ? { blockNumber: Number(cursorBlock), eventIndex: Number(cursorEvent) }
        : null;

    try {
        const page = await queryAccountTransfers({ address, cursor, pageSize });
        return NextResponse.json(page, { headers: CORS_HEADERS });
    } catch (err) {
        console.error('GET /api/address/[address]/transfers failed:', err);
        return NextResponse.json(
            { error: 'Failed to query indexed transfers' },
            { status: 500, headers: CORS_HEADERS },
        );
    }
}
