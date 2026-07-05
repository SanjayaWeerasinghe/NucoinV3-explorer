import type { Meta, StoryObj } from '@storybook/react';
import { nextjsParameters, withStats } from '@storybook-config/decorators';
import { withMockRpc } from '@storybook-config/responsive-decorators';

import { LiveExtrinsicsStatsCard } from '../LiveTransactionStatsCard';

const meta: Meta<typeof LiveExtrinsicsStatsCard> = {
    component: LiveExtrinsicsStatsCard,
    decorators: [withMockRpc, withStats],
    parameters: nextjsParameters,
    tags: ['autodocs'],
    title: 'Components/LiveExtrinsicsStatsCard',
};

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
