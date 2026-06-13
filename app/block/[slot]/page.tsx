import { Metadata } from 'next/types';

import BlockExtrinsicsTabClient from './page-client';

type Props = Readonly<{ params: Promise<{ slot: string }> }>;

export async function generateMetadata(props: Props): Promise<Metadata> {
    const { slot } = await props.params;
    return {
        description: `Extrinsics and details for block #${slot} on the NRA Freedom Blockchain`,
        title: `Block #${slot} | NRA Freedom Blockchain Explorer`,
    };
}

export default async function BlockExtrinsicsTab(props: Props) {
    const params = await props.params;
    return <BlockExtrinsicsTabClient params={params} />;
}
