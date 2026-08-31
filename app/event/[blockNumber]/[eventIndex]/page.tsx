import { Metadata } from 'next/types';

import { EventDetailPageClient } from './page-client';

type Props = Readonly<{ params: Promise<{ blockNumber: string; eventIndex: string }> }>;

export async function generateMetadata(props: Props): Promise<Metadata> {
    const { blockNumber, eventIndex } = await props.params;
    return {
        description: `Event #${eventIndex} in block #${blockNumber} on the NUCoin chain`,
        title: `Event ${blockNumber}-${eventIndex} | NUCoin Explorer`,
    };
}

export default async function EventDetailPage(props: Props) {
    const params = await props.params;
    return <EventDetailPageClient blockNumber={Number(params.blockNumber)} eventIndex={Number(params.eventIndex)} />;
}
