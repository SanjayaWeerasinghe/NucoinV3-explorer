import { NextResponse } from 'next/server';

import { queryChainStats } from '@/app/shared/lib/indexer-db';

export async function GET() {
    try {
        const stats = await queryChainStats();
        return NextResponse.json(stats);
    } catch (err) {
        console.error('GET /api/stats failed:', err);
        return NextResponse.json({ error: 'Failed to query chain stats' }, { status: 500 });
    }
}
