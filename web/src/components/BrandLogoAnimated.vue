<script lang="ts">
// 动画版竹简 Logo：初始卷捆在左侧停留 1s，展开 2.5s，停留 1s，回卷 2.5s。
// 保留备用，当前品牌图标使用静态版 BrandLogo.vue。
let sequence = 0
</script>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 24 })

const uid = `brand-${++sequence}`
const flow = `${uid}-flow`
const glow = `${uid}-glow`
const clip = `${uid}-clip`

const slips = [13, 21, 29, 37, 45]
const inkY = [24.6, 29.6, 34.6, 39.6]
const texts = [
  [3.2, 2.4, 3.0, 0.7],
  [2.6, 3.4, 0.7, 3.0],
  [3.4, 2.2, 3.2, 2.6],
  [0.7, 3.0, 2.4, 3.2],
  [2.4, 3.2, 3.4, 0.7],
]
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="flow" x1="13" y1="13" x2="51" y2="53" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#dcc08a" />
        <stop offset="0.34" stop-color="#c9a063" />
        <stop offset="0.68" stop-color="#b2823f" />
        <stop offset="1" stop-color="#9c6f3c" />
      </linearGradient>
      <filter :id="glow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="0.7" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <clipPath :id="clip">
        <rect x="13" y="9" width="0" height="46">
          <animate
            attributeName="width"
            values="0;0;38;38;0"
            keyTimes="0;0.143;0.5;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
            dur="7s"
            repeatCount="indefinite"
          />
        </rect>
      </clipPath>
    </defs>

    <g
      :clip-path="`url(#${clip})`"
      :stroke="`url(#${flow})`"
      stroke-linecap="round"
      fill="none"
    >
      <g v-for="(x, i) in slips" :key="x">
        <rect :x="x" y="15" width="6" height="36" rx="1.4" stroke-width="1.05" />
        <line
          v-for="(y, j) in inkY"
          :key="j"
          :x1="x + 3 - texts[i][j] / 2"
          :y1="y"
          :x2="x + 3 + texts[i][j] / 2"
          :y2="y"
          stroke-width="0.6"
          stroke-opacity="0.72"
        />
      </g>

      <g stroke="#4a4640" stroke-opacity="0.85">
        <line x1="11.8" y1="22.5" x2="52.2" y2="22.5" stroke-width="0.9" />
        <line x1="11.8" y1="43.5" x2="52.2" y2="43.5" stroke-width="0.9" />
      </g>
    </g>

    <g :stroke="`url(#${flow})`" stroke-width="1.15" stroke-linecap="round" fill="none">
      <rect
        x="6"
        y="13"
        width="14"
        height="40"
        rx="3.5"
        :filter="`url(#${glow})`"
      >
        <animate
          attributeName="x"
          values="6;6;10.7;10.7;6"
          keyTimes="0;0.143;0.5;0.643;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
          dur="7s"
          repeatCount="indefinite"
        />
        <animate
          attributeName="width"
          values="14;14;4.6;4.6;14"
          keyTimes="0;0.143;0.5;0.643;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
          dur="7s"
          repeatCount="indefinite"
        />
        <animate
          attributeName="rx"
          values="3.5;3.5;2.3;2.3;3.5"
          keyTimes="0;0.143;0.5;0.643;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
          dur="7s"
          repeatCount="indefinite"
        />
      </rect>
      <g stroke-width="0.7" stroke-opacity="0.85">
        <animate
          attributeName="opacity"
          values="1;1;0;0;1"
          keyTimes="0;0.143;0.45;0.643;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
          dur="7s"
          repeatCount="indefinite"
        />
        <line x1="8.5" y1="13" x2="8.5" y2="53">
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 0;3.9 0;3.9 0;0 0"
            keyTimes="0;0.143;0.45;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
            dur="7s"
            repeatCount="indefinite"
          />
        </line>
        <line x1="17.5" y1="13" x2="17.5" y2="53">
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 0;-3.9 0;-3.9 0;0 0"
            keyTimes="0;0.143;0.45;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
            dur="7s"
            repeatCount="indefinite"
          />
        </line>
      </g>
      <line x1="13" y1="13" x2="13" y2="53" stroke-width="0.75" stroke-opacity="0.6" />
      <g stroke="#4a4640" stroke-opacity="0.85" stroke-width="0.9">
        <line x1="6" y1="22.5" x2="20" y2="22.5">
          <animate
            attributeName="x1"
            values="6;6;10.7;10.7;6"
            keyTimes="0;0.143;0.5;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
            dur="7s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="x2"
            values="20;20;15.3;15.3;20"
            keyTimes="0;0.143;0.5;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
            dur="7s"
            repeatCount="indefinite"
          />
        </line>
        <line x1="6" y1="43.5" x2="20" y2="43.5">
          <animate
            attributeName="x1"
            values="6;6;10.7;10.7;6"
            keyTimes="0;0.143;0.5;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
            dur="7s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="x2"
            values="20;20;15.3;15.3;20"
            keyTimes="0;0.143;0.5;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
            dur="7s"
            repeatCount="indefinite"
          />
        </line>
      </g>
      <g stroke="#4a4640" stroke-opacity="0.85" stroke-width="0.9">
        <animateTransform
          attributeName="transform"
          type="translate"
          values="0 0;0 0;38 0;38 0;0 0"
          keyTimes="0;0.143;0.5;0.643;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1"
          dur="7s"
          repeatCount="indefinite"
        />
        <animate
          attributeName="opacity"
          values="0;0;1;1;0;0"
          keyTimes="0;0.4;0.5;0.65;0.8;1"
          calcMode="spline"
          keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1;0 0 1 1"
          dur="7s"
          repeatCount="indefinite"
        />
        <path d="M13 22.5C14.9 22.6 16.7 23.2 18.1 24.3" />
        <path d="M13 43.5C14.9 43.7 16.7 44.4 18.1 45.6" />
      </g>
    </g>
  </svg>
</template>
