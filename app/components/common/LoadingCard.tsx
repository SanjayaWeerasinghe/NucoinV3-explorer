import React from 'react';

import { Card, CardBody } from '@/app/shared/ui/Card';

export function LoadingCard({ message: _message }: { message?: string }) {
    return (
        <Card ui="dashkit">
            <CardBody ui="dashkit" className="e-flex e-items-center e-justify-center e-py-10">
                <svg
                    className="e-animate-spin e-text-accent-700"
                    width="32"
                    height="32"
                    viewBox="0 0 32 32"
                    fill="none"
                    aria-label="Loading"
                >
                    <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" />
                    <path d="M16 3a13 13 0 0 1 13 13" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
            </CardBody>
        </Card>
    );
}
