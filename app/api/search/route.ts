import { NextResponse } from 'next/server';

// Search is not implemented for the NUCoin explorer.
// Returns an empty result set so the search UI renders without crashing.
export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get('q') ?? searchParams.get('query') ?? '').trim();
    return NextResponse.json({
        meta: { total: 0 },
        query,
        queryType: 'text',
        results: { tokens: [] },
        success: true,
    });
}
