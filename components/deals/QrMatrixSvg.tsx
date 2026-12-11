'use client';

import React, { useMemo } from 'react';
import { encode } from 'uqr';

interface QrMatrixSvgProps {
  value: string;
  sizePx?: number;
  label?: string;
}

export function QrMatrixSvg({ value, sizePx = 160, label = 'QR Code' }: QrMatrixSvgProps) {
  const qr = useMemo(() => encode(value, { ecc: 'M', border: 2 }), [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      width={sizePx}
      height={sizePx}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      className="bg-white rounded-lg p-1.5 border border-neutral-200"
    >
      <rect width={qr.size} height={qr.size} fill="#ffffff" />
      {qr.data.map((row, y) =>
        row.map((cell, x) =>
          cell ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#09090b" /> : null
        )
      )}
    </svg>
  );
}
