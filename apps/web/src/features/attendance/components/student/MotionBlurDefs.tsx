// SPDX-FileCopyrightText: 2026 Neeraj M
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

export function MotionBlurDefs() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
    >
      <defs>
        {/* Horizontal directional motion blur when moving forward to a later month */}
        <filter
          id="ace-blur-x-fwd"
          x="-6%"
          y="0%"
          width="112%"
          height="100%"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="3.2 0"
            result="blur"
          />
          <feOffset in="blur" dx="2.5" dy="0" result="wake" />
          <feComponentTransfer in="wake" result="wakeSoft">
            <feFuncA type="linear" slope="0.38" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode in="wakeSoft" />
            <feMergeNode in="blur" />
          </feMerge>
        </filter>

        <filter
          id="ace-blur-x-fwd-soft"
          x="-4%"
          y="0%"
          width="108%"
          height="100%"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.2 0" />
        </filter>

        {/* Horizontal directional motion blur when moving backward to an earlier month */}
        <filter
          id="ace-blur-x-bwd"
          x="-6%"
          y="0%"
          width="112%"
          height="100%"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="3.2 0"
            result="blur"
          />
          <feOffset in="blur" dx="-2.5" dy="0" result="wake" />
          <feComponentTransfer in="wake" result="wakeSoft">
            <feFuncA type="linear" slope="0.38" />
          </feComponentTransfer>
          <feMerge>
            <feMergeNode in="wakeSoft" />
            <feMergeNode in="blur" />
          </feMerge>
        </filter>

        <filter
          id="ace-blur-x-bwd-soft"
          x="-4%"
          y="0%"
          width="108%"
          height="100%"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.2 0" />
        </filter>
      </defs>
    </svg>
  );
}
