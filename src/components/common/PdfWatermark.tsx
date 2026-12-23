import React from "react";

interface PdfWatermarkProps {
  text: string;
}

/**
 * Pure vector SVG watermark layered behind printable document content.
 * Uses an explicit hex fill with no CSS color inheritance or alpha opacity
 * so browser print and Windows PDF drivers never flatten it to solid black.
 */
export function PdfWatermark({ text }: PdfWatermarkProps) {
  if (!text) return null;
  const fontSize = text.length > 6 ? 105 : 165;
  const letterSpacing = text.length > 6 ? 16 : 26;

  return (
    <div
      aria-hidden="true"
      className="pdf-watermark invoice-diagonal-watermark absolute inset-0 flex items-center justify-center pointer-events-none z-0 overflow-hidden select-none"
    >
      <svg
        viewBox="0 0 800 1000"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full"
        aria-hidden="true"
      >
        <text
          x="400"
          y="520"
          textAnchor="middle"
          dominantBaseline="middle"
          transform="rotate(-34 400 500)"
          fill="#d8dee8"
          stroke="none"
          fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
          fontSize={fontSize}
          fontWeight="900"
          letterSpacing={letterSpacing}
        >
          {text}
        </text>
      </svg>
    </div>
  );
}
